import {
	type AntigravityHost,
	type AntigravityOptions,
	type AntigravityProvider as AntigravitySdk,
	type AntigravityStatus,
	createAntigravity,
	DEFAULT_TOOLS,
} from "@computah/agents/antigravity";
import type { Tool as SdkTool, TextStreamPart } from "ai";
import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import type {
	zDataSimplePart,
	zSignature,
	zToolResultPart,
} from "#core/features/data/types/part.ts";
import type {
	ModelProvider,
	zModelArg,
} from "#core/features/provider/types/model.ts";
import { ModelProviderUtils } from "#core/features/provider/utils/ModelProviderUtils.ts";
import { AntigravityToolUtils } from "#core/features/tool/utils/AntigravityToolUtils.ts";

const NAME = "antigravity";
/** Its own permission modes. */
const MODES = ["default", "accept-edits", "auto", "plan"] as const;
/** Its thinking levels, lowest first. */
const EFFORTS = ["low", "medium", "high", "xhigh"] as const;
type Effort = (typeof EFFORTS)[number];

/** What a tool's result can hold: other files would only be named to it. */
const RESULT_FILES = [
	"image/png",
	"image/jpeg",
	"image/webp",
	"audio/wav",
	"audio/mpeg",
	"audio/aiff",
	"audio/aac",
	"audio/ogg",
	"audio/flac",
];
/** What the user can attach, sent as it is. */
const SUPPORTED_FILES = [
	...RESULT_FILES,
	"video/mp4",
	"video/mpeg",
	"video/quicktime",
	"video/webm",
	"application/pdf",
];

/** Its own tool that asks the user, whose answer is their next message. */
const ASK_TOOL = `${AntigravityToolUtils.PREFIX}ask_question`;

/** One of `values` that `value` is, if it is one. */
const pick = <T extends string>(values: readonly T[], value: unknown) =>
	values.find((v) => v === value);

const metadataOf = (event: unknown) =>
	(event as { providerMetadata?: Record<string, Record<string, unknown>> })
		?.providerMetadata?.[NAME];

/** Where its session was left. Signatures hold strings, so flags become them. */
const signatureOf = (event: unknown): zSignature | undefined => {
	const metadata = metadataOf(event);
	if (typeof metadata?.sessionId !== "string") return undefined;
	const kept: Record<string, string> = {};
	for (const key of ["sessionId", "cursor", "messageId", "base", "profile"])
		if (typeof metadata[key] === "string") kept[key] = metadata[key] as string;
	// `true` alone says the session can be forked after the part.
	if (metadata.turnEnd) kept.turnEnd = "true";
	return { model: NAME, item: metadata.sessionId, metadata: kept };
};

const text = (value: string): zDataSimplePart[] =>
	value ? [{ id: CommonUtils.getRandomId(), type: "text", value }] : [];

const json = (value: unknown): zDataSimplePart => ({
	id: CommonUtils.getRandomId(),
	type: "json",
	value,
});

/** What one of its own tools returned, as the matching Computah tool would. */
const toOutput = (name: string, output: unknown): zDataSimplePart[] => {
	if (output === undefined || output === null) return [];
	const own = name.startsWith(AntigravityToolUtils.PREFIX)
		? name.slice(AntigravityToolUtils.PREFIX.length)
		: name;
	const value = output as { output?: unknown; exit_code?: unknown };
	if (own === "run_command" && typeof value.output === "string") {
		// Without a code, it still runs: what it says is not the command's.
		if (typeof value.exit_code !== "number") return text(value.output);
		return [
			json({
				stdout: value.output.replace(
					/^Command exited with code -?\d+\.\s*(?:Command output:\r?\n)?/,
					"",
				),
				stderr: "",
				code: value.exit_code,
			}),
		];
	}
	if (typeof output === "string") {
		const read =
			own === "read_file" &&
			/^Showing lines (\d+)-(\d+) of (\d+)\r?\n([\s\S]*)$/.exec(output);
		if (!read) return text(output);
		const [, from, to, total, content] = read;
		return [
			json({ content }),
			...(from === "1" && to === total
				? []
				: text(`Showing lines ${from}-${to} of ${total}`)),
		];
	}
	if (typeof value.output === "string") return text(value.output);
	return typeof output === "object" && !Object.keys(output).length
		? []
		: text(JSON.stringify(output));
};

/** A model family and the thinking levels it is offered with. */
interface Family {
	name: string;
	/** As listed: the one Antigravity prefers first. */
	efforts: Effort[];
}

/** `gemini-helium-high` and its like, listed one per level, by family. */
const toFamilies = (models: AntigravityStatus["models"]): Family[] => {
	const families = new Map<string, Family>();
	for (const { id } of models ?? []) {
		const match = /^(.+)-(low|medium|high|xhigh)$/.exec(id);
		const name = match?.[1] ?? id;
		const family = families.get(name) ?? { name, efforts: [] };
		if (match) family.efforts.push(match[2] as Effort);
		families.set(name, family);
	}
	return [...families.values()];
};

/**
 * Google Antigravity on the user's own plan, through their installed and
 * signed-in `agy`, as a model: one step of its own agent loop at a time,
 * picked up again from its session with the next. Its own tools and prompt
 * are switched on by `native-mode`; Computah's tools work either way. The
 * host runs `agy`: in this process, or another one over a channel.
 */
export const createAntigravityProvider = (
	host: AntigravityHost | (() => AntigravityHost | Promise<AntigravityHost>),
): ModelProvider<AntigravitySdk> => {
	const sdk = createAntigravity({ host });

	/** What `agy` last said it offers, which the models' args follow. */
	let offered: Family[] = [];

	const getEfforts = (name: string) =>
		offered.find((family) => family.name === name)?.efforts ?? [];

	/** Whether a step runs with Antigravity's own tools and prompt. */
	const isNative = (config: { args?: Record<string, unknown> }) =>
		pick(MODES, config.args?.["native-mode"]) !== undefined;

	return {
		name: NAME,
		type: "model",
		settings: [],
		keepsContext: true,

		getSdk: () => sdk,
		getLanguageModel: ({ model }) => sdk(model),
		getEmbeddingModel: () => null,

		async getStatus() {
			let status: AntigravityStatus;
			try {
				status = await sdk.status();
			} catch (error) {
				console.error("[AntigravityProvider] status failed:", error);
				return {
					valid: false,
					error: "Failed to reach Antigravity",
					models: [],
				};
			}
			if (!status.installed)
				return {
					valid: false,
					error: "Install the Antigravity CLI, then run `agy` to sign in",
					models: [],
				};
			if (!status.loggedIn)
				return {
					valid: false,
					error: "Run `agy` and sign in to use Antigravity",
					models: [],
				};
			offered = toFamilies(status.models);
			return {
				valid: true,
				models: offered.map(({ name }) => ({
					name,
					features: ["language", "language:tools"],
					args: this.getModelArgs({ model: name }),
				})),
			};
		},

		getModelArgs({ model }) {
			const args: zModelArg[] = ModelProviderUtils.getModelArgs({
				temperature: false,
				tokensOut: false,
			});
			args.push({
				type: "list",
				name: "native-mode",
				values: ["off", ...MODES],
				default: "off",
			});
			const efforts = getEfforts(model);
			if (efforts.length)
				args.push({
					type: "list",
					name: "effort",
					values: EFFORTS.filter((effort) => efforts.includes(effort)),
					default: efforts[0],
				});
			return args;
		},

		/**
		 * `native-mode` is Computah's: off, Antigravity runs bare, with only
		 * Computah's prompt and tools; otherwise with its own prompt, tools and
		 * setup, its tools asking for approval as the mode says.
		 */
		getSdkOptions({ config, folders }) {
			const { args } = ModelProviderUtils.applyDefaultArgs({
				config: { ...config },
				args: this.getModelArgs({ model: config.model }),
			});
			const native = isNative({ args });
			const [cwd, ...additionalDirectories] = folders ?? [];
			const options: AntigravityOptions = {
				cwd,
				additionalDirectories,
				systemPromptPreset: native ? "antigravity" : null,
				builtinTools: native ? "antigravity" : [],
				mode: pick(MODES, args["native-mode"]),
				effort: pick(getEfforts(config.model), args.effort),
			};
			return { [NAME]: JSON.parse(JSON.stringify(options)) };
		},

		/** Declared so its calls come under names that aren't Computah's. */
		getSdkTools({ config }): Record<string, SdkTool> {
			if (!isNative(config)) return {};
			return Object.fromEntries(
				DEFAULT_TOOLS.map((name) => [
					`${AntigravityToolUtils.PREFIX}${name}`,
					sdk.tools.builtin(name) as SdkTool,
				]),
			);
		},

		runsTools: ({ config }) => isNative(config),

		getFileProfile(_) {
			return {
				formats: SUPPORTED_FILES,
				tokens: { family: "gemini" as const },
			};
		},

		async getPartTransformed({ config, part }) {
			const profile = this.getFileProfile?.({ config });
			if (part.type === "file")
				return await ModelProviderUtils.getPartTransformed({ part, profile });
			if (
				part.type === "toolResult" &&
				!part.providerExecuted &&
				part.output.some((item) => item.type === "file")
			) {
				const output = await Promise.all(
					part.output.map((item) =>
						ModelProviderUtils.getPartTransformed({
							part: item,
							profile: profile && { ...profile, formats: RESULT_FILES },
						}),
					),
				);
				return [{ ...part, output: output.flat() as zDataSimplePart[] }];
			}
			return undefined;
		},

		getPartSignature: ({ event }) => signatureOf(event),

		getPartSignatureReturn({ part }) {
			if (part.signature?.model !== NAME || !part.signature.metadata)
				return undefined;
			const { turnEnd, ...metadata } = part.signature.metadata;
			return { [NAME]: { ...metadata, ...(turnEnd && { turnEnd: true }) } };
		},

		getEventTransformed: ({ event }) => readEvent(event),

		shouldContinue({ events }) {
			// The step's finish has the provider's metadata; the stream's own has none.
			const finish = events.findLast((event) => event.type === "finish-step");
			const awaiting = metadataOf(finish)?.awaiting;
			return Array.isArray(awaiting) && awaiting.includes("continue");
		},
	};
};

/** Antigravity's own events, as Computah's; undefined for any other. */
const readEvent = (
	event: TextStreamPart<any>,
): ReturnType<
	NonNullable<ModelProvider<AntigravitySdk>["getEventTransformed"]>
> => {
	const signature = signatureOf(event);

	if (event.type === "tool-approval-request")
		return [{ type: "approval", id: event.toolCall.toolCallId }];

	// It ends its turn to ask, and reports the call done with the next one:
	// too late for the message it is in, so it is settled here instead.
	if (event.type === "tool-call" && event.toolName === ASK_TOOL)
		return [
			{
				type: "data",
				value: {
					type: "toolCall",
					id: event.toolCallId,
					name: event.toolName,
					input: event.input,
					providerExecuted: true,
					signature,
				},
			},
			{
				type: "data",
				value: {
					type: "toolResult",
					id: event.toolCallId,
					name: event.toolName,
					providerExecuted: true,
					output: text("Reply with your answer to continue"),
					signature,
				},
			},
		];

	if (
		(event.type === "tool-result" || event.type === "tool-error") &&
		event.providerExecuted
	) {
		if (event.toolName === ASK_TOOL) return [];
		const output = event.type === "tool-result" ? event.output : event.error;
		const result: zToolResultPart = {
			type: "toolResult",
			id: event.toolCallId,
			name: event.toolName,
			providerExecuted: true,
			output: toOutput(event.toolName, output),
			...(event.type === "tool-error" && { error: true }),
			signature,
		};
		return [{ type: "data", value: result }];
	}

	if (event.type === "custom" && metadataOf(event)) return [];

	return undefined;
};
