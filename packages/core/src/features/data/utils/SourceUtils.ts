import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import { SnippetService } from "#core/features/data/services/SnippetService.ts";
import type { ActionState } from "#core/features/data/types/action.ts";
import type { MemoryState } from "#core/features/data/types/memory.ts";
import type { MessageState } from "#core/features/data/types/message.ts";
import type {
	zToolCallPart,
	zToolResultPart,
} from "#core/features/data/types/part.ts";
import { DataUtils } from "#core/features/data/utils/DataUtils.ts";
import { PathUtils } from "#core/features/file/utils/PathUtils.ts";
import type { zWebContext } from "#core/features/provider/types/web.ts";
import { search_chats } from "#core/features/tool/tools/memories/search_chats.ts";
import { edit_file } from "#core/features/tool/tools/shell/edit_file.ts";
import { glob_files } from "#core/features/tool/tools/shell/glob_files.ts";
import { read_files } from "#core/features/tool/tools/shell/read_files.ts";
import { search_files } from "#core/features/tool/tools/shell/search_files.ts";
import { write_file } from "#core/features/tool/tools/shell/write_file.ts";
import { search_web } from "#core/features/tool/tools/web/search_web.ts";
import { view_web } from "#core/features/tool/tools/web/view_web.ts";
import type { Toolset } from "#core/features/tool/types/tool.ts";
import { GitHubSourceUtils } from "#core/features/tool/utils/GitHubSourceUtils.ts";
import { ToolCallUtils } from "#core/features/tool/utils/ToolCallUtils.ts";
import { ToolUtils } from "#core/features/tool/utils/ToolUtils.ts";

export type Source = {
	key: string;
	/** The tool call that produced it, which models also cite by its ID. */
	call?: string;
	/** Other identifiers a model might cite this source by (e.g. a message ID from search_chats). */
	aliases?: string[];
} & (
	| {
			type: "web";
			value: zWebContext;
	  }
	| { type: "memory"; value: MemoryState }
	| { type: "action"; value: ActionState }
	| { type: "file"; value: { path: string; directory: boolean } }
	| { type: "chat"; value: { id: string; title: string } }
	/**
	 * A cited call whose result is none of the above. It is already drawn in
	 * the chat, so it is pointed at rather than listed anywhere.
	 */
	| { type: "toolCall"; value: { id: string; title: string; error: boolean } }
);

type SourceDisplay<T extends Source["type"] | "unknown"> =
	(T extends Source["type"]
		? Extract<Source, { type: T }>
		: { type: "unknown" }) & {
		emoji: string;
		title: string;
		description: string;
	};

type SourceDisplayType =
	| SourceDisplay<"web">
	| SourceDisplay<"memory">
	| SourceDisplay<"action">
	| SourceDisplay<"file">
	| SourceDisplay<"chat">
	| SourceDisplay<"toolCall">
	| SourceDisplay<"unknown">;

const SOURCE_DISTANCE_LIMIT = 0.1;

const EMOJIS: Record<SourceDisplayType["type"], string> = {
	web: "🔗",
	memory: "🧠",
	action: "⚡",
	file: "📎",
	chat: "💬",
	toolCall: "🔧",
	unknown: "❔",
};

const SCHEME_PREFIX = /^[a-z][a-z0-9+.-]*:\/\//i;
const FILE_LOCALHOST_PREFIX = /^file:\/\/localhost(?=\/)/i;
const WWW_PREFIX = /^www\.(?=[^/\s]+\.[^/\s]+)/i;
const WINDOWS_LEADING_SLASH = /^\/([a-z]:\/)/i;
const SOURCE_PREFIX = /^([a-z][a-z0-9_-]*?)(?:[_-]?(?:id|path|url))?:\s*/i;

const PREFIX_TYPES: Record<string, Source["type"] | "call" | "any"> = {
	chat: "chat",
	chats: "chat",
	conversation: "chat",
	thread: "chat",
	message: "chat",
	msg: "chat",
	tool: "call",
	tools: "call",
	tool_call: "call",
	"tool-call": "call",
	toolcall: "call",
	call: "call",
	function: "call",
	fn: "call",
	memory: "memory",
	memories: "memory",
	mem: "memory",
	fact: "memory",
	action: "action",
	actions: "action",
	act: "action",
	schedule: "action",
	task: "action",
	file: "file",
	files: "file",
	path: "file",
	dir: "file",
	directory: "file",
	folder: "file",
	upload: "file",
	skill: "file",
	local: "file",
	fs: "file",
	web: "web",
	url: "web",
	uri: "web",
	link: "web",
	page: "web",
	site: "web",
	github: "web",
	source: "any",
	sources: "any",
	src: "any",
	ref: "any",
	doc: "any",
	id: "any",
	cite: "any",
	citation: "any",
	attachment: "any",
	result: "any",
	record: "any",
};

interface NormalizedKey {
	/** Trimmed, unquoted, decoded, slash-normalized, lowercased key with prefixes kept. */
	raw: string;
	/** Canonical key with known prefixes (`chat:`, `tool:`, ...) and schemes (`*://`, `www.`) removed. */
	stripped: string;
	/** Source type hinted by a dropped prefix or scheme, used to break ties. */
	hint?: Source["type"] | "call";
}

const stripOuterWrappers = (value: string) => {
	let current = value.trim();
	while (current.length >= 2) {
		if (
			(current.startsWith('"') && current.endsWith('"')) ||
			(current.startsWith("'") && current.endsWith("'")) ||
			(current.startsWith("`") && current.endsWith("`")) ||
			(current.startsWith("<") && current.endsWith(">"))
		) {
			current = current.slice(1, -1).trim();
		} else {
			break;
		}
	}
	return current.replace(/^["'`]+|["'`]+$/g, "").trim();
};

const safeDecodeURI = (value: string) => {
	if (!value.includes("%")) return value;
	try {
		return decodeURI(value);
	} catch {
		return value;
	}
};

const normalizeBasic = (key: string) => {
	const cleaned = safeDecodeURI(stripOuterWrappers(key))
		.replace(/^\\\\\?\\UNC\\/, "//")
		.replace(/^\\\\\?\\/, "")
		.replace(/\\/g, "/")
		.toLowerCase();
	return cleaned.length > 1 ? cleaned.replace(/\/+$/, "") : cleaned;
};

const parseNormalized = (key: string): NormalizedKey => {
	const raw = normalizeBasic(key);
	if (!raw) return { raw: "", stripped: "" };

	let current = raw;
	let hint: Source["type"] | "call" | undefined;
	let hadScheme = false;

	while (current) {
		if (FILE_LOCALHOST_PREFIX.test(current)) {
			current = current.replace(FILE_LOCALHOST_PREFIX, "");
			hint ??= "file";
			hadScheme = true;
			continue;
		}
		const schemeMatch = SCHEME_PREFIX.exec(current);
		if (schemeMatch) {
			const scheme = schemeMatch[0].slice(0, -3).toLowerCase();
			if (scheme === "http" || scheme === "https") hint ??= "web";
			else if (scheme === "file") hint ??= "file";
			current = current.slice(schemeMatch[0].length);
			hadScheme = true;
			continue;
		}
		const prefixMatch = SOURCE_PREFIX.exec(current);
		if (prefixMatch) {
			const mapped = PREFIX_TYPES[prefixMatch[1].toLowerCase()];
			if (mapped) {
				if (mapped !== "any") hint ??= mapped;
				current = current.slice(prefixMatch[0].length);
				continue;
			}
		}
		break;
	}

	if (hadScheme) {
		current = current.replace(WINDOWS_LEADING_SLASH, "$1");
	}
	if (WWW_PREFIX.test(current)) {
		current = current.replace(WWW_PREFIX, "");
	}
	current = current.trim();
	if (current.length > 1) current = current.replace(/\/+$/, "");

	return { raw, stripped: current, hint };
};

const matchesHint = (
	hint: NormalizedKey["hint"],
	type: Source["type"],
): boolean => !!hint && (hint === "call" ? type === "toolCall" : hint === type);

const boundedDistance = (a: string, b: string) => {
	const length = Math.max(a.length, b.length);
	if (!length) return 0;
	if (Math.abs(a.length - b.length) / length >= SOURCE_DISTANCE_LIMIT) {
		return Number.POSITIVE_INFINITY;
	}
	return CommonUtils.getDistance(a, b);
};

interface IndexedEntry {
	source: Source;
	raw: string;
	stripped: string;
}

interface SourceIndex {
	byRaw: Map<string, Source[]>;
	byStripped: Map<string, Source[]>;
	byCall: Map<string, Source[]>;
	entries: IndexedEntry[];
	calls: { call: string; sources: Source[] }[];
}

const buildIndex = (sources?: Source[]): SourceIndex => {
	const byRaw = new Map<string, Source[]>();
	const byStripped = new Map<string, Source[]>();
	const byCall = new Map<string, Source[]>();
	const entries: IndexedEntry[] = [];

	const push = (map: Map<string, Source[]>, key: string, source: Source) => {
		const list = map.get(key);
		if (list) list.push(source);
		else map.set(key, [source]);
	};

	for (const source of sources ?? []) {
		const targets = source.aliases?.length
			? [source.key, ...source.aliases]
			: [source.key];
		for (const target of targets) {
			const parsed = parseNormalized(target);
			if (!parsed.stripped) continue;
			push(byRaw, parsed.raw, source);
			push(byStripped, parsed.stripped, source);
			entries.push({
				source,
				raw: parsed.raw,
				stripped: parsed.stripped,
			});
		}

		if (source.call) {
			const call = parseNormalized(source.call).stripped;
			if (call) push(byCall, call, source);
		}
	}

	return {
		byRaw,
		byStripped,
		byCall,
		entries,
		calls: [...byCall.entries()].map(([call, list]) => ({
			call,
			sources: list,
		})),
	};
};

interface ResolvedMatch {
	keys: string[];
	distance: number;
	exact: boolean;
	target: string;
}

const pickByHint = (candidates: Source[], hint: NormalizedKey["hint"]) =>
	(hint
		? candidates.find((source) => matchesHint(hint, source.type))
		: undefined) ?? candidates[0];

const resolveSource = (
	index: SourceIndex,
	parsed: NormalizedKey,
):
	| { source: Source; distance: number; exact: boolean; target: string }
	| undefined => {
	if (!parsed.stripped) return;

	const rawMatches = index.byRaw.get(parsed.raw);
	if (rawMatches?.length) {
		const source = pickByHint(rawMatches, parsed.hint);
		return { source, distance: 0, exact: true, target: parsed.stripped };
	}

	const strippedMatches = index.byStripped.get(parsed.stripped);
	if (strippedMatches?.length) {
		const source = pickByHint(strippedMatches, parsed.hint);
		return { source, distance: 0, exact: true, target: parsed.stripped };
	}

	let best:
		| {
				source: Source;
				distance: number;
				hintMatch: boolean;
				target: string;
		  }
		| undefined;
	for (const entry of index.entries) {
		const distance = boundedDistance(entry.stripped, parsed.stripped);
		if (distance >= SOURCE_DISTANCE_LIMIT) continue;
		const hintMatch = matchesHint(parsed.hint, entry.source.type);
		if (
			!best ||
			distance < best.distance ||
			(distance === best.distance && hintMatch && !best.hintMatch)
		) {
			best = {
				source: entry.source,
				distance,
				hintMatch,
				target: entry.stripped,
			};
		}
	}

	return best
		? {
				source: best.source,
				distance: best.distance,
				exact: false,
				target: best.target,
			}
		: undefined;
};

/**
 * Resolves a single candidate span against the index, checking both direct
 * sources (keys and aliases) and call IDs that expand to produced sources.
 */
const resolveCandidate = (
	index: SourceIndex,
	candidate: string,
): ResolvedMatch | undefined => {
	const parsed = parseNormalized(candidate);
	if (!parsed.stripped) return;

	// An exact direct source match wins, unless the key is a call ID that
	// produced multiple sources (a fallback toolCall source has key === call).
	const direct = resolveSource(index, parsed);
	if (direct?.exact) {
		return {
			keys: [direct.source.key],
			distance: 0,
			exact: true,
			target: direct.target,
		};
	}

	const exactCall = index.byCall.get(parsed.stripped);
	if (exactCall?.length) {
		return {
			keys: exactCall.map((source) => source.key),
			distance: 0,
			exact: true,
			target: parsed.stripped,
		};
	}

	let bestCall:
		| { keys: string[]; distance: number; target: string }
		| undefined;
	for (const entry of index.calls) {
		const distance = boundedDistance(entry.call, parsed.stripped);
		if (distance >= SOURCE_DISTANCE_LIMIT) continue;
		if (!bestCall || distance < bestCall.distance) {
			bestCall = {
				keys: entry.sources.map((source) => source.key),
				distance,
				target: entry.call,
			};
		}
	}

	if (direct && (!bestCall || direct.distance <= bestCall.distance)) {
		return {
			keys: [direct.source.key],
			distance: direct.distance,
			exact: false,
			target: direct.target,
		};
	}
	if (bestCall) {
		return { ...bestCall, exact: false };
	}
	return undefined;
};

const findClosestSource = ({
	sources,
	key,
}: {
	sources?: Source[];
	key: string;
}) => {
	const parsed = parseNormalized(key);
	if (!parsed.stripped || !sources?.length) return;
	return resolveSource(buildIndex(sources), parsed)?.source;
};

interface Token {
	text: string;
	start: number;
	end: number;
}

const tokenize = (raw: string): Token[] => {
	const tokens: Token[] = [];
	for (const match of raw.matchAll(/[^\s,;]+/g)) {
		tokens.push({
			text: match[0],
			start: match.index,
			end: match.index + match[0].length,
		});
	}
	return tokens;
};

/** Claude Code's own file tools, by the input naming the file each works on. */
const CLAUDE_CODE_FILE_TOOLS: Record<string, string> = {
	Read: "file_path",
	Write: "file_path",
	Edit: "file_path",
	MultiEdit: "file_path",
	NotebookEdit: "notebook_path",
};

/** Sources read out of a supported tool's result. */
const fromToolCall = ({
	part,
	result,
	toolsets,
}: {
	part: zToolCallPart;
	result?: zToolResultPart;
	toolsets: Toolset<any>[];
}): Source[] => {
	const { tool } = ToolUtils.find({ toolsets, part });
	const field = tool ? undefined : CLAUDE_CODE_FILE_TOOLS[part.name];
	const path = field && result && !result.error ? part.input?.[field] : null;
	if (typeof path === "string" && path) {
		return [{ key: path, type: "file", value: { path, directory: false } }];
	}
	if (tool?.name.startsWith("github_") && !result?.error) {
		return GitHubSourceUtils.parse(tool.name, ToolUtils.json(result, true)).map(
			(value) => ({ key: value.url, type: "web", value }),
		);
	}
	if (ToolUtils.is(toolsets, part, search_web)) {
		const output = ToolUtils.json<typeof search_web>(result, true);
		return (
			output.map((value) => ({
				key: value.url,
				type: "web",
				value,
			})) ?? []
		);
	} else if (ToolUtils.is(toolsets, part, view_web)) {
		const output = ToolUtils.json<typeof view_web>(result);
		return output[0]
			? [{ key: output[0].url, type: "web", value: output[0] }]
			: [];
	} else if (ToolUtils.is(toolsets, part, search_chats)) {
		const chats = new Map<string, { title: string; aliases: Set<string> }>();
		for (const item of ToolUtils.json<typeof search_chats>(result, true)) {
			const existing = chats.get(item.chat_id);
			if (existing) {
				existing.aliases.add(item.id);
				if (existing.title === "Untitled chat" && item.chat_title) {
					existing.title = item.chat_title;
				}
			} else {
				chats.set(item.chat_id, {
					title: item.chat_title ?? "Untitled chat",
					aliases: new Set([item.id]),
				});
			}
		}
		return [...chats.entries()].map(([id, { title, aliases }]) => ({
			key: id,
			aliases: [...aliases],
			type: "chat",
			value: { id, title },
		}));
	} else if (ToolUtils.is(toolsets, part, read_files)) {
		// Each read file, and each entry of each directory listed.
		return ToolUtils.json<typeof read_files>(result, true).flatMap(
			(read): Source[] =>
				read.error
					? []
					: read.entries
						? read.entries.map((entry) => ({
								key: entry.path,
								type: "file",
								value: { path: entry.path, directory: entry.is_dir },
							}))
						: [
								{
									key: read.path,
									type: "file",
									value: { path: read.path, directory: false },
								},
							],
		);
	} else if (ToolUtils.is(toolsets, part, search_files)) {
		const output = ToolUtils.json<typeof search_files>(result, true);
		return output.map((item) => ({
			key: item.path,
			type: "file",
			value: {
				path: item.path,
				directory: false,
			},
		}));
	} else if (ToolUtils.is(toolsets, part, glob_files)) {
		return ToolUtils.json<typeof glob_files>(result, true).map((path) => ({
			key: path,
			type: "file",
			value: { path, directory: false },
		}));
	} else if (
		ToolUtils.is(toolsets, part, write_file) ||
		ToolUtils.is(toolsets, part, edit_file)
	) {
		return ToolUtils.json<typeof write_file>(result).map(({ path }) => ({
			key: path,
			type: "file",
			value: { path, directory: false },
		}));
	}
	return [];
};

export const SourceUtils = {
	/**
	 * Greedily resolves the simple source list emitted by models without
	 * requiring a quoting or escaping format. Always matches the longest
	 * possible span from the raw string first (so file paths may contain spaces
	 * or commas), only falling back to splitting off one space/delimiter token
	 * when nothing matches at the current position.
	 */
	matchKeys: ({ sources, keys }: { sources?: Source[]; keys: string }) => {
		const raw = keys.trim();
		if (!raw) return [];

		const index = buildIndex(sources);

		// Fast path for an exact match on the entire string (including edge
		// cases like keys starting or ending with punctuation).
		const exactWhole = resolveCandidate(index, raw);
		if (exactWhole?.exact) return [...new Set(exactWhole.keys)];

		const tokens = tokenize(raw);
		if (!tokens.length) return [];

		const matched: string[] = [];
		for (let start = 0; start < tokens.length; ) {
			let best: { keys: string[]; end: number } | undefined;

			for (let end = tokens.length; end > start; end--) {
				const span = raw.slice(tokens[start].start, tokens[end - 1].end);
				const match = resolveCandidate(index, span);
				if (!match) continue;

				// Prevent a fuzzy match on a long key from swallowing trailing
				// tokens when a shorter prefix is strictly closer to the same
				// target (e.g. a long path followed by another citation).
				if (!match.exact && end > start + 1) {
					const shorter = parseNormalized(
						raw.slice(tokens[start].start, tokens[end - 2].end),
					);
					if (
						shorter.stripped &&
						CommonUtils.getDistance(match.target, shorter.stripped) <
							match.distance
					) {
						continue;
					}
				}

				best = { keys: match.keys, end };
				break;
			}

			if (best) {
				matched.push(...best.keys);
				start = best.end;
			} else {
				const fallback = stripOuterWrappers(tokens[start].text);
				if (fallback) matched.push(fallback);
				start++;
			}
		}

		return [...new Set(matched)];
	},

	find: ({
		message,
		toolsets,
	}: {
		message: Pick<MessageState, "data">;
		toolsets: Toolset<any>[];
	}): Source[] => {
		return message.data.flat().flatMap((part, _index, array): Source[] => {
			if (part.type === "attachment") {
				if (part.content.type === "web") {
					const url = part.source.replace(/^web:/, "");
					return [
						{
							key: url,
							type: "web",
							value: {
								url,
								title: part.content.title,
								content: part.content.content,
							},
						},
					];
				}
				if (
					part.content.type === "chat" ||
					(part.content.type === "unavailable" &&
						part.source.startsWith("chat:"))
				) {
					const id = part.source.replace(/^chat:/, "");
					return [
						{
							key: id,
							type: "chat",
							value: {
								id,
								title:
									(part.content.type === "chat" ? part.content.title : null) ||
									part.label ||
									"Untitled chat",
							},
						},
					];
				}
				if (
					part.content.type === "file" ||
					part.content.type === "directory" ||
					(part.content.type === "unavailable" &&
						!part.source.startsWith("web:") &&
						!part.source.startsWith("browser:") &&
						!part.source.startsWith("window:"))
				) {
					return [
						{
							key: part.source,
							type: "file",
							value: {
								path: part.source,
								directory: part.content.type === "directory",
							},
						},
					];
				}
			}
			if (part.type === "toolCall" && !part.partial) {
				const result = array.find(
					(p): p is zToolResultPart =>
						p.type === "toolResult" && p.id === part.id,
				);
				const produced = fromToolCall({ part, result, toolsets });
				if (produced.length)
					return produced.map((source) => ({ ...source, call: part.id }));

				const status = ToolCallUtils.getStatus({
					part: { ...part, result },
					toolsets,
				});
				return [
					{
						key: part.id,
						call: part.id,
						type: "toolCall",
						value: {
							id: part.id,
							title: ToolCallUtils.resolveStatus(status)
								.map((piece) => piece.text)
								.join(" "),
							error: !!result?.error,
						},
					},
				];
			}
			if (part.type === "toolResult" && part.changes) {
				return part.changes.files
					.filter((change) => change.after !== undefined || change.skipped)
					.map(
						(change): Source => ({
							key: change.path,
							type: "file",
							value: { path: change.path, directory: false },
						}),
					);
			}
			return [];
		});
	},

	/** The emoji any source of `type` is shown with. */
	getTypeEmoji: (type: SourceDisplayType["type"]) => EMOJIS[type],

	/** The emoji {@link SourceUtils.getDisplay} would give, without the rest of it. */
	getEmoji: ({ sources, key }: { sources?: Source[]; key: string }) =>
		EMOJIS[findClosestSource({ sources, key })?.type ?? "unknown"],

	getDisplay: ({
		sources,
		key,
		text,
	}: {
		sources?: Source[];
		key: string;
		text: string;
	}): SourceDisplayType => {
		if (!key) console.warn("[SourceUtils] source is missing a key");
		const source = findClosestSource({ sources, key });

		if (source?.type === "web") {
			return {
				...source,
				emoji: EMOJIS.web,
				title: PathUtils.hostname(source.value.url) ?? key,
				description: SnippetService.getSnippet({
					text: source.value.content,
					query: text,
				}),
			};
		} else if (source?.type === "memory") {
			return {
				...source,
				emoji: EMOJIS.memory,
				title: source.value.fact,
				description: `Learned ${CommonUtils.formatDate({ date: source.value.createdAt, relative: true })}.`,
			};
		} else if (source?.type === "action") {
			return {
				...source,
				emoji: EMOJIS.action,
				title: DataUtils.getTextCleaned({ data: source.value.data }),
				description: source.value.nextRunAt
					? `Next run ${CommonUtils.formatDate({ date: source.value.nextRunAt, relative: true })}.`
					: "All runs completed.",
			};
		} else if (source?.type === "file") {
			return {
				...source,
				emoji: EMOJIS.file,
				title: PathUtils.name(source.value.path),
				description: source.value.path,
			};
		} else if (source?.type === "chat") {
			return {
				...source,
				emoji: EMOJIS.chat,
				title: source.value.title,
				description: "Chat",
			};
		} else if (source?.type === "toolCall") {
			return {
				...source,
				emoji: EMOJIS.toolCall,
				title: source.value.title,
				description: source.value.error ? "Tool call failed" : "Tool call",
			};
		} else {
			return {
				type: "unknown",
				title: key,
				description: "Source not found",
				emoji: EMOJIS.unknown,
			};
		}
	},
} as const;
