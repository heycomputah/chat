import { execFile } from "node:child_process";
import type { Dirent } from "node:fs";
import { open, readdir } from "node:fs/promises";
import { join } from "node:path";

/** Directories read at once while walking a tree. */
const WALK_CONCURRENCY = 32;

/** Files open at once while reading several. */
const READ_CONCURRENCY = 32;

/**
 * macOS BSD `SF_DATALESS` flag (`<sys/stat.h>`): marks an evicted FileProvider
 * stub (iCloud Drive, OneDrive, etc.). Calling `readdir` or `read` on one
 * blocks inside the kernel while FileProvider materializes it — potentially
 * indefinitely, pinning Node's libuv worker threads.
 */
const SF_DATALESS = 0x40000000;

/** Max paths and UTF-8 bytes per `/usr/bin/stat` call, well under `ARG_MAX`. */
const STAT_MAX_PATHS = 500;
const STAT_MAX_BYTES = 64 * 1024;
const STAT_FIELD_SEP = "\x1f";
const STAT_RECORD_SEP = "\x1e";
const STAT_FORMAT = `%Xf${STAT_FIELD_SEP}%N${STAT_RECORD_SEP}`;

/** Parse `/usr/bin/stat -n -f "%Xf\x1f%N\x1e"` output into `SF_DATALESS` paths. */
const parseDataless = (output: string): Set<string> => {
	const dataless = new Set<string>();
	for (const record of output.split(STAT_RECORD_SEP)) {
		if (!record) continue;
		const separator = record.indexOf(STAT_FIELD_SEP);
		if (separator <= 0) continue;
		const flags = Number.parseInt(record.slice(0, separator), 16);
		if ((flags & SF_DATALESS) !== 0) {
			dataless.add(record.slice(separator + 1));
		}
	}
	return dataless;
};

const chunkPaths = (paths: readonly string[]): string[][] => {
	const chunks: string[][] = [];
	let chunk: string[] = [];
	let bytes = 0;
	for (const path of paths) {
		const size = Buffer.byteLength(path) + 1;
		if (
			chunk.length &&
			(chunk.length >= STAT_MAX_PATHS || bytes + size > STAT_MAX_BYTES)
		) {
			chunks.push(chunk);
			chunk = [];
			bytes = 0;
		}
		chunk.push(path);
		bytes += size;
	}
	if (chunk.length) chunks.push(chunk);
	return chunks;
};

const readStatFlags = (paths: string[]): Promise<string> =>
	new Promise((resolve) => {
		execFile(
			"/usr/bin/stat",
			["-n", "-f", STAT_FORMAT, "--", ...paths],
			{ env: {}, maxBuffer: 10 * 1024 * 1024, timeout: 5_000 },
			// Missing or unreadable paths make `stat` exit non-zero while still
			// printing records for every other path, so always read `stdout`.
			(_error, stdout) => resolve(stdout ?? ""),
		);
	});

/** `ShellCapability` file system calls over Node's, for `NodeShellService`. */
export const FileSystemUtils = {
	parseDataless,

	/**
	 * Paths among `paths` that are cloud-evicted (`SF_DATALESS`) stubs on macOS.
	 * Uses `/usr/bin/stat` (`lstat`), which reads inode flags without triggering
	 * FileProvider materialization. Empty on other platforms.
	 */
	getDataless: async (paths: readonly string[]): Promise<Set<string>> => {
		if (process.platform !== "darwin" || !paths.length) return new Set();
		const dataless = new Set<string>();
		for (const chunk of chunkPaths(paths)) {
			for (const path of parseDataless(await readStatFlags(chunk))) {
				dataless.add(path);
			}
		}
		return dataless;
	},

	/**
	 * `ShellCapability.walk`: breadth-first, one level at a time, with each
	 * level's directories read concurrently. Order is the same as reading them
	 * one by one — each directory's entries sorted, directories in the order
	 * they were found.
	 */
	walk: async ({
		path,
		maxDepth,
		maxEntries,
		prune,
	}: {
		path: string;
		maxDepth: number;
		maxEntries: number;
		prune: string[];
	}) => {
		const pruned = new Set(prune);
		const entries: { path: string; is_dir: boolean }[] = [];
		let truncated = false;

		if ((await FileSystemUtils.getDataless([path])).has(path)) {
			return { root: path, entries, truncated: false };
		}

		// A missing root is a real error; an unreadable subdirectory is not.
		let level: { path: string; listing: Dirent[] }[] = [
			{ path, listing: await readdir(path, { withFileTypes: true }) },
		];

		for (let depth = 0; level.length; depth++) {
			const next: string[] = [];

			for (const directory of level) {
				const listing = directory.listing
					.map((entry) => ({
						path: join(directory.path, entry.name),
						name: entry.name,
						is_dir: entry.isDirectory(),
					}))
					.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

				for (const entry of listing) {
					if (entries.length >= maxEntries)
						return { root: path, entries, truncated: true };

					entries.push({ path: entry.path, is_dir: entry.is_dir });
					if (!entry.is_dir || pruned.has(entry.name.toLowerCase())) continue;
					if (depth + 1 > maxDepth) truncated = true;
					else next.push(entry.path);
				}
			}

			if (!next.length) break;

			level = [];
			// Stop reading directories for the next level once we already have
			// enough entries buffered to exceed `maxEntries` on the next pass.
			const remaining = maxEntries - entries.length;
			let buffered = 0;
			for (const chunk of chunkPaths(next)) {
				if (buffered > remaining) break;
				const skipped = await FileSystemUtils.getDataless(chunk);
				const safe = skipped.size
					? chunk.filter((directory) => !skipped.has(directory))
					: chunk;
				for (
					let index = 0;
					index < safe.length && buffered <= remaining;
					index += WALK_CONCURRENCY
				) {
					const batch = await Promise.all(
						safe.slice(index, index + WALK_CONCURRENCY).map(async (dir) => ({
							path: dir,
							listing: await readdir(dir, { withFileTypes: true }).catch(
								() => [] as Dirent[],
							),
						})),
					);
					for (const item of batch) buffered += item.listing.length;
					level.push(...batch);
				}
			}
		}

		return { root: path, entries, truncated };
	},

	/**
	 * `ShellCapability.readFiles`: at most `maxBytes` of each file, a few at a
	 * time, with a file that cannot be read left as null.
	 */
	readFiles: async ({
		paths,
		maxBytes,
	}: {
		paths: string[];
		maxBytes: number;
	}) => {
		const skipped = await FileSystemUtils.getDataless(paths);
		const read = async (path: string) => {
			if (skipped.has(path)) return null;
			const file = await open(path, "r");
			try {
				const { size } = await file.stat();
				const data = new Uint8Array(Math.min(size, maxBytes));
				const { bytesRead } = await file.read(data, 0, data.length, 0);
				return { data: data.subarray(0, bytesRead), size };
			} finally {
				await file.close();
			}
		};

		const results: ({ data: Uint8Array; size: number } | null)[] = [];
		for (let index = 0; index < paths.length; index += READ_CONCURRENCY) {
			const batch = await Promise.all(
				paths
					.slice(index, index + READ_CONCURRENCY)
					.map((path) => read(path).catch(() => null)),
			);
			results.push(...batch);
		}
		return results;
	},
} as const;
