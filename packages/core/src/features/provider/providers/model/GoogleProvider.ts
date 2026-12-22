import {
	createGoogle,
	type GoogleGenerativeAIProvider,
	type GoogleLanguageModelOptions,
} from "@ai-sdk/google";
import type { Format } from "@computah/files";
import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import type { zDataPart } from "#core/features/data/types/part.ts";
import type {
	ModelProvider,
	zModel,
	zModelArg,
} from "#core/features/provider/types/model.ts";
import { ModelProviderUtils } from "#core/features/provider/utils/ModelProviderUtils.ts";

/** What Gemini reads as it is: images, audio, video and PDF. */
const FORMATS: Format[] = [
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/heic",
	"image/heif",
	"audio/wav",
	"audio/mpeg",
	"audio/aiff",
	"audio/aac",
	"audio/ogg",
	"audio/flac",
	"video/mp4",
	"video/mpeg",
	"video/quicktime",
	"video/x-msvideo",
	"video/x-flv",
	"video/webm",
	"video/x-ms-wmv",
	"video/3gpp",
	"application/pdf",
];

type ThinkingLevel = NonNullable<
	NonNullable<GoogleLanguageModelOptions["thinkingConfig"]>["thinkingLevel"]
>;

const GEMINI_4_THINKING: {
	groups: string[];
	values: readonly ThinkingLevel[];
	default: ThinkingLevel;
}[] = [
	{
		groups: ["gemini 4 carbon"],
		values: ["low", "medium", "high"],
		default: "medium",
	},
	{
		groups: ["gemini 4 neon", "gemini 4 hydrogen"],
		values: ["low", "medium", "high", "xhigh"],
		default: "high",
	},
	{
		groups: ["gemini 4 helium", "gemini helium"],
		values: ["minimal", "low", "medium", "high", "xhigh"],
		default: "high",
	},
];

function getGemini4Thinking(model: string) {
	return GEMINI_4_THINKING.find(({ groups }) =>
		ModelProviderUtils.isModel(model, ...groups),
	);
}

const GEMINI_4_CONTEXT_TOKENS = 1_048_576;

const SERVICE_TIERS = ["standard", "flex", "priority"] as const;

const MEDIA_RESOLUTIONS = {
	low: "MEDIA_RESOLUTION_LOW",
	medium: "MEDIA_RESOLUTION_MEDIUM",
	high: "MEDIA_RESOLUTION_HIGH",
} as const;

export const GoogleProvider: ModelProvider<GoogleGenerativeAIProvider> = {
	name: "google",
	type: "model",

	settings: ["apiKey"],

	getSdk({ user }) {
		if (!user?.settings?.providers?.google?.apiKey) return null;
		return createGoogle({
			apiKey: user.settings.providers.google.apiKey as string,
		});
	},

	getSdkOptions({ config }) {
		const thinking = getGemini4Thinking(config.model);
		if (thinking) {
			const args = config.args;
			const resolution = Object.entries(MEDIA_RESOLUTIONS).find(
				([name]) => name === args?.["media-resolution"],
			);
			const tier = SERVICE_TIERS.find(
				(tier) => tier === args?.["service-tier"],
			);
			return {
				google: {
					thinkingConfig: {
						thinkingLevel:
							thinking.values.find((level) => level === args?.thinking) ??
							thinking.default,
						includeThoughts: args?.["thought-summaries"] !== false,
					},
					mediaResolution: resolution?.[1],
					serviceTier: tier === "standard" ? undefined : tier,
				} satisfies GoogleLanguageModelOptions,
			};
		}

		return {
			google: {
				thinkingConfig:
					config.args?.thinking ||
					(config.args?.["thinking-budget"] &&
						config.args["thinking-budget"] !== "auto")
						? {
								includeThoughts: true,
								thinkingLevel: config.args?.thinking,
								thinkingBudget:
									config.args?.["thinking-budget"] &&
									config.args["thinking-budget"] !== "auto"
										? parseInt(config.args["thinking-budget"] as string, 10)
										: undefined,
							}
						: undefined,
				responseModalities: ModelProviderUtils.isModel(config.model, "gemini 3")
					? ["TEXT", "IMAGE"]
					: undefined,
			} satisfies GoogleLanguageModelOptions,
		};
	},

	async getStatus({ user }) {
		if (!user?.settings?.providers?.google?.apiKey)
			return { valid: false, models: [] };

		try {
			const response = await fetch(
				`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
					user.settings.providers.google.apiKey as string,
				)}`,
			);

			const json = (await response.json()) as {
				models: { name: string; supportedGenerationMethods: string[] }[];
			};

			return {
				valid: true,
				models: json.models.flatMap(({ name, supportedGenerationMethods }) => {
					name = name.split("/").slice(-1)[0];

					if (supportedGenerationMethods.includes("generateContent")) {
						return {
							name,
							features: ["language", "language:tools"],
							args: this.getModelArgs({ model: name }),
						} satisfies zModel;
					}

					if (supportedGenerationMethods.includes("embedContent")) {
						return {
							name,
							features: ["embedding"],
							args: this.getModelArgs({ model: name }),
						} satisfies zModel;
					}

					return [];
				}),
			};
		} catch (error) {
			return {
				valid: false,
				error: CommonUtils.formatError({ error }),
				models: [],
			};
		}
	},

	getModelArgs({ model }) {
		const thinking = getGemini4Thinking(model);
		if (thinking) {
			return [
				{
					name: "tokens-in",
					type: "range",
					min: 1_000,
					max: GEMINI_4_CONTEXT_TOKENS,
					default: 200_000,
				},
				{
					name: "tokens-out",
					type: "range",
					min: 1_000,
					max: GEMINI_4_CONTEXT_TOKENS,
					default: 65_536,
				},
				{
					name: "thinking",
					type: "list",
					values: [...thinking.values],
					default: thinking.default,
				},
				{ name: "thought-summaries", type: "toggle", default: true },
				{
					name: "media-resolution",
					type: "list",
					values: ["auto", ...Object.keys(MEDIA_RESOLUTIONS)],
					default: "auto",
				},
				{
					name: "service-tier",
					type: "list",
					values: [...SERVICE_TIERS],
					default: "standard",
				},
			];
		}

		const args: zModelArg[] = [];
		if (ModelProviderUtils.isModel(model, "gemini")) {
			args.push(...ModelProviderUtils.getModelArgs({ temperature: 2 }));
			if (ModelProviderUtils.isModel(model, "gemini 2.5")) {
				args.push({
					name: "thinking-budget",
					type: "list",
					values: ["auto", "0", "2500", "5000", "7500", "10000"],
					default: "auto",
				});
			}
			if (ModelProviderUtils.isModel(model, "gemini 3")) {
				args.push({
					name: "thinking",
					type: "list",
					values: ["minimal", "low", "medium", "high"],
					default: "medium",
				});
			}
		}
		return args;
	},

	getLanguageModel({ user, model, env }) {
		return this.getSdk({ user, model, env })?.languageModel(model) ?? null;
	},

	getEmbeddingModel({ user, model, env }) {
		return this.getSdk({ user, model, env })?.embeddingModel(model) ?? null;
	},

	getFileProfile() {
		return { formats: FORMATS, tokens: { family: "gemini" } };
	},

	async getPartTransformed({ config, part }) {
		const parts: zDataPart[] = [];

		if (
			ModelProviderUtils.isModel(config.model, "gemini") &&
			part.type === "text"
		) {
			const youtubeRegex =
				/(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/watch\?v=|youtube\.com\/shorts\/|youtu\.be\/)([A-Za-z0-9-_]{11})\S*/g;
			let lastIndex = 0;
			let match: RegExpMatchArray | null;

			while (true) {
				match = youtubeRegex.exec(part.value);
				if (!match) break;
				const textBefore = part.value.substring(lastIndex, match.index);
				if (textBefore.length) {
					parts.push({ ...part, value: textBefore });
				}
				parts.push({
					id: CommonUtils.getRandomId(),
					type: "file",
					data: `https://www.youtube.com/watch?v=${match[1]}`,
					mime: "video/mp4",
				});
				lastIndex = youtubeRegex.lastIndex;
			}

			const textAfter = part.value.substring(lastIndex);
			if (textAfter.length) {
				parts.push({ ...part, value: textAfter });
			}
		} else {
			parts.push(part);
		}

		return (
			await Promise.all(
				parts.map((part) =>
					ModelProviderUtils.getPartTransformed({
						part,
						profile: this.getFileProfile?.({ config }),
					}),
				),
			)
		).flat();
	},

	getPartSignature({ config, event }) {
		if ("providerMetadata" in event) {
			return {
				model: config.model,
				reasoning: event.providerMetadata?.google?.thoughtSignature as any,
			};
		}
	},

	getPartSignatureReturn({ config, part }) {
		if ("signature" in part) {
			return {
				google: {
					thoughtSignature:
						(part.signature?.model === config.model
							? part.signature.reasoning
							: undefined) ?? "skip_thought_signature_validator",
				},
			};
		}
	},
};
