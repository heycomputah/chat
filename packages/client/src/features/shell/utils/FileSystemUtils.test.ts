import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FileSystemUtils } from "#client/features/shell/utils/FileSystemUtils.ts";

describe("FileSystemUtils", () => {
	describe("parseDataless", () => {
		it("extracts only paths with the macOS SF_DATALESS flag (0x40000000)", () => {
			const output = [
				"0\x1f/Users/ryan/Projects/app/.gitignore",
				"40008060\x1f/Users/ryan/Desktop/SQLProject/.gitignore",
				"40000060\x1f/Users/ryan/Documents/Tiny Chat/Icon (macOS).icon",
				"8060\x1f/Users/ryan/Desktop/local.txt",
				"c0000000\x1f/Users/ryan/Desktop/line\nbreak.icon",
				"",
			].join("\x1e");

			expect([...FileSystemUtils.parseDataless(output)]).toEqual([
				"/Users/ryan/Desktop/SQLProject/.gitignore",
				"/Users/ryan/Documents/Tiny Chat/Icon (macOS).icon",
				"/Users/ryan/Desktop/line\nbreak.icon",
			]);
		});

		it("ignores empty or malformed records", () => {
			expect([...FileSystemUtils.parseDataless("")]).toEqual([]);
			expect([...FileSystemUtils.parseDataless("not-hex\x1f/foo\x1e")]).toEqual(
				[],
			);
			expect([...FileSystemUtils.parseDataless("missing-sep\x1e")]).toEqual([]);
		});
	});

	describe("walk", () => {
		let dir: string;

		beforeEach(() => {
			dir = mkdtempSync(join(tmpdir(), "fs-utils-test-"));
		});

		afterEach(() => {
			rmSync(dir, { recursive: true, force: true });
		});

		it("walks breadth-first and truncates cleanly when maxEntries is reached", async () => {
			for (const name of ["a", "b", "c"]) {
				mkdirSync(join(dir, name));
				for (let index = 0; index < 4; index++) {
					writeFileSync(join(dir, name, `file-${index}.txt`), "hi");
				}
			}

			const full = await FileSystemUtils.walk({
				path: dir,
				maxDepth: 5,
				maxEntries: 100,
				prune: [],
			});
			expect(full.truncated).toBe(false);
			expect(full.entries).toHaveLength(15);

			const exact = await FileSystemUtils.walk({
				path: dir,
				maxDepth: 5,
				maxEntries: 15,
				prune: [],
			});
			expect(exact.truncated).toBe(false);
			expect(exact.entries).toHaveLength(15);

			const capped = await FileSystemUtils.walk({
				path: dir,
				maxDepth: 5,
				maxEntries: 6,
				prune: [],
			});
			expect(capped.truncated).toBe(true);
			expect(capped.entries).toHaveLength(6);
			expect(capped.entries.map((entry) => entry.path)).toEqual(
				full.entries.slice(0, 6).map((entry) => entry.path),
			);
		});
	});
});
