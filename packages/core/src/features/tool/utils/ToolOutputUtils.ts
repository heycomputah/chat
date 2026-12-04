import type { DistributiveOmit } from "#core/core/types/common.ts";
import type { zDataSimplePart } from "#core/features/data/types/part.ts";

/** Colour, cursor and title escapes: CSI, OSC, and the short two-byte kind. */
const ANSI =
	// biome-ignore lint/suspicious/noControlCharactersInRegex: matching escapes is the point
	/\u001B\[[0-?]*[ -/]*[@-~]|\u001B][^\u0007\u001B]*(?:\u0007|\u001B\\)|\u001B[ -/]*[0-~]/g;

/**
 * Characters of text one tool result may hold, about 30k tokens: room for any
 * single read an agent needs, while no one call can swamp the context.
 */
const MAX_RESULT_CHARS = 100_000;

/** The shortest any string in a result is clipped to before parts are dropped. */
const MIN_STRING = 200;

/** A result part without its id, as a tool returns it. */
type ResultPart = DistributiveOmit<zDataSimplePart, "id">;

/** What a part costs as text the model reads. Files are measured elsewhere. */
const getLength = (part: ResultPart): number => {
	if (part.type === "text") return part.value.length;
	if (part.type === "json") return (JSON.stringify(part.value) ?? "").length;
	return 0;
};

const getTotal = (parts: ResultPart[]) =>
	parts.reduce((total, part) => total + getLength(part), 0);

const clipString = (value: string, cap: number) =>
	value.length <= cap
		? value
		: `${value.slice(0, cap)}\n… [${value.length - cap} more characters]`;

/** Text cut to `cap` characters, keeping its head and its tail. */
const clipText = (value: string, cap: number) => {
	if (value.length <= cap) return value;
	const head = Math.ceil(cap / 2);
	const tail = cap - head;
	return `${value.slice(0, head)}\n\n[… ${value.length - cap} characters omitted to save context …]\n\n${tail ? value.slice(-tail) : ""}`;
};

/** A JSON value with every string longer than `cap` clipped to it. */
const clipValue = (value: unknown, cap: number): unknown => {
	if (typeof value === "string") return clipString(value, cap);
	if (Array.isArray(value)) return value.map((item) => clipValue(item, cap));
	if (value && typeof value === "object")
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [key, clipValue(item, cap)]),
		);
	return value;
};

const getLongestString = (value: unknown): number => {
	if (typeof value === "string") return value.length;
	if (Array.isArray(value))
		return value.reduce<number>(
			(longest, item) => Math.max(longest, getLongestString(item)),
			0,
		);
	if (value && typeof value === "object")
		return getLongestString(Object.values(value));
	return 0;
};

/**
 * Every tool that can return an unbounded amount of text runs it through here
 * first. Keeping the head and the tail is deliberate: the head carries the
 * command's intent and the tail carries its outcome, and the part in between is
 * what an agent least often needs.
 */
export const ToolOutputUtils = {
	/** Terminal output without its colour and cursor escapes, with `\n` lines. */
	stripAnsi: (text: string): string =>
		text.replace(ANSI, "").replace(/\r\n/g, "\n"),

	/**
	 * Terminal output as it last appeared: escapes removed, and each line
	 * reduced to what followed its last carriage return, which is how progress
	 * bars and spinners redraw themselves.
	 */
	getPlain: (text: string): string =>
		ToolOutputUtils.stripAnsi(text)
			.split("\n")
			.map((line) => line.slice(line.lastIndexOf("\r") + 1))
			.join("\n"),

	getBounded: ({
		text,
		maxChars = 20_000,
		maxLines = 300,
		label = "output",
	}: {
		text: string;
		maxChars?: number;
		maxLines?: number;
		label?: string;
	}): string => {
		if (!text) return text;

		const lines = text.split("\n");
		if (text.length <= maxChars && lines.length <= maxLines) return text;

		const headLines = Math.ceil(maxLines / 2);
		const tailLines = Math.floor(maxLines / 2);
		const head = lines
			.slice(0, headLines)
			.join("\n")
			.slice(0, maxChars / 2);
		const tail = lines
			.slice(Math.max(headLines, lines.length - tailLines))
			.join("\n")
			.slice(-maxChars / 2);

		const omitted = text.length - head.length - tail.length;
		if (omitted <= 0) return text;

		return `${head}\n\n[… ${omitted} characters of ${label} omitted; re-run against a narrower target to see them …]\n\n${tail}`;
	},

	/**
	 * The largest `cap` for which the lengths, each cut to it, sum to at most
	 * `budget`: shares a budget so that short items stay whole and only the
	 * longest are cut, all to the same length.
	 */
	getCap: (lengths: number[], budget: number): number => {
		const sorted = [...lengths].sort((a, b) => a - b);
		let remaining = budget;
		for (let i = 0; i < sorted.length; i++) {
			const cap = Math.floor(remaining / (sorted.length - i));
			if (sorted[i] > cap) return Math.max(0, cap);
			remaining -= sorted[i];
		}
		return sorted.at(-1) ?? 0;
	},

	/**
	 * A tool's whole result, held to `maxChars` of text however its parts add
	 * up, so one call cannot fill the context. The longest strings — in text
	 * parts and anywhere inside JSON values — are cut first, all to the same
	 * length, so identifiers, links and short fields survive and JSON keeps its
	 * shape. Only if that is not enough are trailing parts dropped. Files are
	 * left alone. Deterministic, so a result bounded once reads the same on
	 * every later step.
	 */
	getPartsBounded: <T extends ResultPart>(
		parts: T[],
		maxChars = MAX_RESULT_CHARS,
	): T[] => {
		if (getTotal(parts) <= maxChars) return parts;

		const clip = (cap: number): T[] =>
			parts.map((part) => {
				if (part.type === "text")
					return { ...part, value: clipText(part.value, cap) };
				if (part.type === "json")
					return { ...part, value: clipValue(part.value, cap) };
				return part;
			});

		// The longest cap that fits, by bisection on the measured result.
		let low = MIN_STRING;
		let high = Math.max(
			MIN_STRING,
			...parts.map((part) =>
				part.type === "text"
					? part.value.length
					: part.type === "json"
						? getLongestString(part.value)
						: 0,
			),
		);
		let best = clip(low);
		if (getTotal(best) <= maxChars) {
			while (high - low > 1) {
				const cap = Math.floor((low + high) / 2);
				const clipped = clip(cap);
				if (getTotal(clipped) <= maxChars) {
					low = cap;
					best = clipped;
				} else high = cap;
			}
			return best;
		}

		// Too many parts to fit even cut short: keep the leading ones, in order,
		// with room left for the notice saying how many were dropped.
		const room = maxChars - 200;
		const kept: T[] = [];
		let total = 0;
		let omitted = 0;
		for (const part of best) {
			const length = getLength(part);
			if (length && (omitted || (total && total + length > room))) {
				omitted++;
				continue;
			}
			total += length;
			// A single part that still doesn't fit is kept as text.
			kept.push(
				length > room
					? ({
							type: "text",
							value: clipText(
								part.type === "json"
									? (JSON.stringify(part.value) ?? "")
									: part.type === "text"
										? part.value
										: "",
								room - 100,
							),
						} as T)
					: part,
			);
		}
		if (omitted)
			kept.push({
				type: "text",
				value: `[${omitted} more ${omitted === 1 ? "part" : "parts"} of this result omitted to save context; ask for fewer items or a later page to see them.]`,
			} as T);
		return kept;
	},

	/**
	 * Accumulates output as it arrives while holding only its head and tail, so
	 * a command that never stops writing (`find /`) cannot exhaust memory, or
	 * stall the thread that later has to bound it. Sized well above what
	 * `getBounded` keeps, so its cut is the one the model sees.
	 */
	collect: (limit = 256 * 1024) => {
		let head = "";
		let tail = "";
		let omitted = 0;
		return {
			push: (chunk: string) => {
				if (head.length < limit) {
					const room = limit - head.length;
					head += chunk.slice(0, room);
					chunk = chunk.slice(room);
					if (!chunk) return;
				}
				tail += chunk;
				if (tail.length > limit * 2) {
					omitted += tail.length - limit;
					tail = tail.slice(-limit);
				}
			},
			text: () => {
				if (!omitted) return head + tail;
				return `${head}\n[… ${omitted} characters omitted …]\n${tail}`;
			},
		};
	},
} as const;
