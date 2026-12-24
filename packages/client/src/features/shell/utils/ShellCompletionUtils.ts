import type { ShellEnvironment } from "#core/core/types/capability.ts";

type Dialect = ShellEnvironment["dialect"];
type Quote = '"' | "'";

/** The word the cursor is at the end of, as a shell would read it. */
export interface ShellWord {
	/** Where it starts in the command, an opening quote and all. */
	start: number;
	/** What it reads as, with its quotes and escapes taken out. */
	text: string;
	/** The quote it opened with and leaves open, which a completion keeps. */
	quote: Quote | null;
	/** Whether it names the command to run, rather than an argument to one. */
	isCommand: boolean;
}

/** One way to finish a word: what it is written as, and what closes it. */
export interface ShellCompletion {
	value: string;
	label: string;
	detail?: string;
	suffix: string;
	isPartial: boolean;
}

/** Words after which the next one is a command again: `sudo make`. */
const PREFIX_COMMANDS = new Set([
	"builtin",
	"command",
	"env",
	"exec",
	"nice",
	"nohup",
	"sudo",
	"time",
	"timeout",
	"watch",
	"xargs",
]);

const ASSIGNMENT_REGEX = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** Characters that end a word and start a command after them. */
const COMMAND_OPERATORS: Record<Dialect, RegExp> = {
	bash: /[|&;()]/,
	powershell: /[|&;(){}]/,
};

/** Characters written escaped outside of quotes, for the shell to read them as they are. */
const BASH_SPECIAL = /[\s\\'"$`!&|;<>()*?[\]{}#]/g;
/** Characters that need a PowerShell word quoted. */
const POWERSHELL_SPECIAL = /[\s'"$`&(){};,|<>@#]/;

/** The bash builtins and keywords, which are commands with no file on the path. */
export const BASH_BUILTINS = [
	"alias",
	"bg",
	"cd",
	"command",
	"declare",
	"echo",
	"eval",
	"exec",
	"exit",
	"export",
	"false",
	"fg",
	"for",
	"function",
	"history",
	"if",
	"jobs",
	"kill",
	"local",
	"printf",
	"pushd",
	"popd",
	"pwd",
	"read",
	"set",
	"source",
	"test",
	"time",
	"trap",
	"true",
	"type",
	"ulimit",
	"umask",
	"unalias",
	"unset",
	"until",
	"wait",
	"while",
] as const;

export const ShellCompletionUtils = {
	/**
	 * The word that ends at `offset`, read as `dialect` reads it: its quotes
	 * and escapes taken out, and whether it is in the place of a command.
	 */
	word: ({
		text,
		offset,
		dialect,
	}: {
		text: string;
		offset: number;
		dialect: Dialect;
	}): ShellWord => {
		const escapeChar = dialect === "powershell" ? "`" : "\\";

		let start = offset;
		let word = "";
		let isInWord = false;
		let quote: Quote | null = null;
		let isEscaped = false;
		let isCommand = true;
		let isRedirect = false;

		/** A word ended: what comes after it is an argument, unless it hands on to a command. */
		const end = () => {
			if (!isInWord) return;
			if (isRedirect) isRedirect = false;
			else if (
				!isCommand ||
				!(PREFIX_COMMANDS.has(word) || ASSIGNMENT_REGEX.test(word))
			)
				isCommand = false;
			isInWord = false;
		};

		for (let index = 0; index < offset; index += 1) {
			const char = text[index] as string;
			const next = text[index + 1];

			if (isEscaped) {
				word += char;
				isEscaped = false;
				continue;
			}

			if (quote === "'") {
				// PowerShell writes a single quote inside single quotes twice.
				if (char === "'" && dialect === "powershell" && next === "'") {
					word += "'";
					index += 1;
				} else if (char === "'") quote = null;
				else word += char;
				continue;
			}

			if (quote === '"') {
				if (char === '"') quote = null;
				else if (
					char === escapeChar &&
					(dialect === "powershell" || /["\\$`]/.test(next ?? ""))
				)
					isEscaped = true;
				else word += char;
				continue;
			}

			if (/\s/.test(char) || COMMAND_OPERATORS[dialect].test(char)) {
				end();
				if (COMMAND_OPERATORS[dialect].test(char)) {
					isCommand = true;
					isRedirect = false;
				}
				continue;
			}
			if (char === "<" || char === ">") {
				end();
				isRedirect = true;
				continue;
			}

			if (!isInWord) {
				isInWord = true;
				start = index;
				word = "";
			}

			if (char === escapeChar) isEscaped = true;
			else if (char === "'" || char === '"') quote = char;
			// An option's value is a word of its own: `--file=pa`.
			else if (char === "=" && !isCommand && word.startsWith("-")) {
				start = index + 1;
				word = "";
			} else word += char;
		}

		if (!isInWord) return { start: offset, text: "", quote: null, isCommand };

		return {
			start,
			text: word,
			// A quote opened partway through a word is written over by escapes.
			quote: quote && text[start] === quote ? quote : null,
			isCommand: isCommand && !isRedirect,
		};
	},

	/**
	 * `value` written back as a word of `dialect`: inside the quote it was
	 * opened with, or escaped. `close` is what ends it.
	 */
	quote: ({
		value,
		quote,
		dialect,
	}: {
		value: string;
		quote: Quote | null;
		dialect: Dialect;
	}): { text: string; close: string } => {
		if (dialect === "powershell") {
			if (quote === '"')
				return { text: `"${value.replace(/["$`]/g, "`$&")}`, close: '"' };
			if (quote === "'" || POWERSHELL_SPECIAL.test(value))
				return { text: `'${value.replace(/'/g, "''")}`, close: "'" };
			return { text: value, close: "" };
		}
		if (quote === '"')
			return { text: `"${value.replace(/["$`\\]/g, "\\$&")}`, close: '"' };
		if (quote === "'")
			return { text: `'${value.replace(/'/g, "'\\''")}`, close: "'" };
		return { text: value.replace(BASH_SPECIAL, "\\$&"), close: "" };
	},

	/**
	 * A path being written, as the directory to list and the start of the
	 * name in it. The directory keeps its separator: `src/`, `C:\`.
	 */
	split: ({ path, dialect }: { path: string; dialect: Dialect }) => {
		const separators = dialect === "powershell" ? /[\\/]/ : /\//;
		let index = path.length - 1;
		while (index >= 0 && !separators.test(path[index] as string)) index -= 1;
		return {
			directory: path.slice(0, index + 1),
			name: path.slice(index + 1),
			separator: index >= 0 ? (path[index] as string) : undefined,
		};
	},

	/** The last part of a path, whichever separator spells it. */
	basename: (path: string) =>
		path
			.split(/[\\/]+/)
			.filter(Boolean)
			.at(-1) ?? path,

	/** The longest start every one of `values` shares. */
	sharedStart: (values: readonly string[]) => {
		const [first = "", ...rest] = values;
		let length = first.length;
		for (const value of rest) {
			let index = 0;
			while (index < length && value[index] === first[index]) index += 1;
			length = index;
		}
		return first.slice(0, length);
	},

	/**
	 * `names` that start with `start`: as written, or else whatever the case,
	 * with hidden ones left out unless they are asked for. Sorted.
	 */
	match: ({ names, start }: { names: Iterable<string>; start: string }) => {
		const visible = [...names].filter(
			(name) => start.startsWith(".") || !name.startsWith("."),
		);
		let matched = visible.filter((name) => name.startsWith(start));
		if (!matched.length) {
			const lower = start.toLowerCase();
			matched = visible.filter((name) => name.toLowerCase().startsWith(lower));
		}
		return [...new Set(matched)].sort((a, b) => a.localeCompare(b));
	},
} as const;
