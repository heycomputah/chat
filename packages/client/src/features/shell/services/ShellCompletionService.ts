import type { Client } from "#client/client.ts";
import { createChatShellCapability } from "#client/core/capabilities/createChatShellCapability.ts";
import { createShellCapability } from "#client/core/capabilities/createShellCapability.ts";
import { useChatStore } from "#client/features/chat/stores/useChatStore.ts";
import { ShellCommandUtils } from "#client/features/shell/utils/ShellCommandUtils.ts";
import {
	BASH_BUILTINS,
	type ShellCompletion,
	ShellCompletionUtils,
} from "#client/features/shell/utils/ShellCompletionUtils.ts";
import type {
	ShellCapability,
	ShellEnvironment,
} from "#core/core/types/capability.ts";

/** Completions offered at most, of the thousands a short start can match. */
const MAX_ITEMS = 200;

/** How long a directory read is trusted for: briefly on Tab, longer to narrow a list. */
const DIRECTORY_TTL = { complete: 2_000, refine: 30_000 } as const;

/** How long the commands on the path are trusted for, so new installs turn up. */
const COMMANDS_TTL = 5 * 60_000;

/** How long the commands on the path may take to read before what was read is used. */
const COMMANDS_TIMEOUT = 3_000;

/** Extensions Windows runs a program by without, which completions leave off. */
const WINDOWS_EXTENSIONS_REGEX = /\.(?:exe|cmd|bat|com|ps1)$/i;

const ABSOLUTE_REGEX = /^(?:[\\/]|[A-Za-z]:[\\/]|~)/;

type Reason = keyof typeof DIRECTORY_TTL;

/** The completions for a word, and the range of the text they are written over. */
export interface ShellCompletions {
	start: number;
	end: number;
	items: ShellCompletion[];
}
type Entry = { path: string; is_dir: boolean };

const directories = new Map<
	string,
	{ at: number; entries: Promise<Entry[]> }
>();
const commands = new Map<string, { at: number; names: Promise<string[]> }>();

/** The shell a command written with `!` runs in, as `ShellCommandService.run` picks it. */
const getShell = async (
	client: Client,
): Promise<{ key: string; shell: ShellCapability }> => {
	if (client.shell)
		return { key: "host", shell: await createShellCapability({ client }) };
	const chat = useChatStore.getState().active.chatId ?? undefined;
	return {
		key: `chat:${chat ?? ""}`,
		shell: await createChatShellCapability({ client, chat }),
	};
};

/** `path` against `cwd`, joined with whichever separator `cwd` uses. */
const resolve = (cwd: string | undefined, path: string) => {
	if (!cwd || ABSOLUTE_REGEX.test(path)) return path || ".";
	const separator = cwd.includes("/") || !cwd.includes("\\") ? "/" : "\\";
	return path ? `${cwd.replace(/[\\/]+$/, "")}${separator}${path}` : cwd || ".";
};

const readDir = async ({
	key,
	shell,
	path,
	reason,
}: {
	key: string;
	shell: ShellCapability;
	path: string;
	reason: Reason;
}) => {
	const cwd = await shell.cwd?.().catch(() => undefined);
	const resolved = resolve(cwd, path);
	const id = `${key}:${resolved}`;
	const cached = directories.get(id);
	if (cached && Date.now() - cached.at < DIRECTORY_TTL[reason])
		return await cached.entries;

	const entries = shell.readDir({ path: resolved }).catch(() => []);
	directories.set(id, { at: Date.now(), entries });
	return await entries;
};

/** Every command the shell can run by name: what is on its path, and its builtins. */
const readCommands = (
	key: string,
	shell: ShellCapability,
	environment: ShellEnvironment,
) => {
	const id = `${key}:${environment.label}`;
	const cached = commands.get(id);
	if (cached && Date.now() - cached.at < COMMANDS_TTL) return cached.names;

	const read = async (): Promise<string[]> => {
		if (environment.dialect === "powershell") {
			const { stdout } = await shell.exec({
				command:
					"(Get-Command -CommandType Application,Cmdlet,Function,Alias -ErrorAction SilentlyContinue).Name",
			});
			return stdout
				.split(/\r?\n/)
				.map((name) => name.trim().replace(WINDOWS_EXTENSIONS_REGEX, ""))
				.filter(Boolean);
		}

		const { stdout } = await shell.exec({ command: `printf '%s' "$PATH"` });
		const names = new Set<string>(BASH_BUILTINS);
		// Read side by side, and whatever has come in by the timeout is enough.
		const reads = [...new Set(stdout.split(":").filter(Boolean))].map(
			async (path) => {
				for (const entry of await shell.readDir({ path }).catch(() => []))
					if (!entry.is_dir)
						names.add(ShellCompletionUtils.basename(entry.path));
			},
		);
		await Promise.race([
			Promise.allSettled(reads),
			new Promise((done) => setTimeout(done, COMMANDS_TIMEOUT)),
		]);
		return [...names];
	};

	const names = read().catch(() => [...BASH_BUILTINS]);
	commands.set(id, { at: Date.now(), names });
	return names;
};

/**
 * Tab completion for a command run with `!`: the command's name from what the
 * shell can run, and paths from the files the command would run against — the
 * user's own, or the chat's where there is no shell (the web). Paths are
 * written as that shell spells and quotes them.
 */
export const ShellCompletionService = {
	/**
	 * The completions for the word that ends at `offset` in `command`, and the
	 * range of `command` they are written over. Null for none.
	 */
	complete: async ({
		client,
		command,
		offset,
		reason = "complete",
	}: {
		client: Client;
		command: string;
		offset: number;
		reason?: Reason;
	}): Promise<ShellCompletions | null> => {
		const { key, shell } = await getShell(client);
		const environment: ShellEnvironment = shell.environment?.() ?? {
			os: "linux",
			dialect: "bash",
			label: "bash",
		};
		const { dialect } = environment;

		const word = ShellCompletionUtils.word({ text: command, offset, dialect });
		const range = { start: word.start, end: offset };
		const written = (value: string) =>
			ShellCompletionUtils.quote({ value, quote: word.quote, dialect });

		// A name with no path in it is a command to look up; a command written
		// as a path (`./build.sh`) is completed as one.
		const isPath = /[\\/]/.test(word.text) || /^[.~]/.test(word.text);
		if (word.isCommand && !isPath) {
			// Every command there is is too many to list.
			if (!word.text) return null;
			const names = ShellCompletionUtils.match({
				names: await readCommands(key, shell, environment),
				start: word.text,
			});
			if (names.length)
				return {
					...range,
					items: names.slice(0, MAX_ITEMS).map((name) => {
						const { text, close } = written(name);
						return {
							value: text,
							label: name,
							suffix: `${close} `,
							isPartial: false,
						};
					}),
				};
		}

		const { directory, name, separator } = ShellCompletionUtils.split({
			path: word.text,
			dialect,
		});
		// A directory is written on with the separator it was written with.
		const slash =
			separator ??
			(dialect === "powershell" && environment.os === "windows" ? "\\" : "/");

		const entries = await readDir({ key, shell, path: directory, reason });
		const isDirectory = new Map<string, boolean>();
		for (const entry of entries) {
			const base = ShellCompletionUtils.basename(entry.path);
			isDirectory.set(base, entry.is_dir || isDirectory.get(base) === true);
		}

		const names = ShellCompletionUtils.match({
			names: isDirectory.keys(),
			start: name,
		});
		if (!names.length) return null;

		return {
			...range,
			items: names.slice(0, MAX_ITEMS).map((match) => {
				const isDir = isDirectory.get(match) === true;
				const { text, close } = written(
					`${directory}${match}${isDir ? slash : ""}`,
				);
				return {
					value: text,
					label: isDir ? `${match}${slash}` : match,
					suffix: isDir ? "" : `${close} `,
					isPartial: isDir,
				};
			}),
		};
	},

	/**
	 * {@link ShellCompletionService.complete} for all the editor holds, `!` and
	 * all, with its offsets into that. Null before the command starts.
	 */
	completeEditor: async ({
		client,
		text,
		offset,
		reason,
	}: {
		client: Client;
		text: string;
		offset: number;
		reason?: Reason;
	}): Promise<ShellCompletions | null> => {
		const start =
			text.length - text.trimStart().length + ShellCommandUtils.PREFIX.length;
		if (offset < start) return null;
		const completions = await ShellCompletionService.complete({
			client,
			command: text.slice(start),
			offset: offset - start,
			reason,
		});
		return (
			completions && {
				start: completions.start + start,
				end: completions.end + start,
				items: completions.items,
			}
		);
	},
} as const;
