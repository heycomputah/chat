import { zConfig } from "#core/features/data/types/message.ts";
import type { zDataPart } from "#core/features/data/types/part.ts";
import {
	FileConvertService,
	type FileProfile,
} from "#core/features/file/services/FileConvertService.ts";
import type {
	ModelProvider,
	ModelProviderStatus,
	zModel,
	zModelArg,
	zModelFeature,
} from "#core/features/provider/types/model.ts";
import type {
	ProviderState,
	ProviderStatus,
} from "#core/features/provider/types/provider.ts";
import { VERBOSE } from "#core/logger.ts";

type ModelRef = Pick<zConfig, "provider" | "model">;

function modelTerms(value: string): string[] {
	// Keep version components together. Long date or build numbers start a new term.
	return (
		value
			.toLowerCase()
			.match(/\d+(?:[._-]\d{1,2}(?![a-z0-9]))*(?![a-z0-9])|[a-z0-9]+/g) ?? []
	).map((term) => term.replace(/[_-]/g, "."));
}

export const ModelProviderUtils = {
	/** Every model on offer with `feature`, in provider order. */
	getModels: ({
		providers,
		feature,
	}: {
		providers: ProviderState<ProviderStatus>[];
		feature: zModelFeature;
	}): { provider: string; model: zModel }[] =>
		providers
			.filter(
				(provider): provider is ProviderState<ModelProviderStatus> =>
					provider.type === "model" &&
					Array.isArray((provider.status as ModelProviderStatus).models),
			)
			.flatMap((provider) =>
				provider.status.models
					.filter((model) => model.features.includes(feature))
					.map((model) => ({ provider: provider.name, model })),
			),

	/**
	 * The config to chat with: the first of `candidates` naming a language model
	 * still on offer. When none does, the first candidate keeps its tools and
	 * skills but moves to an available model, preferring one that is not hidden.
	 * Null only when no language model is on offer at all.
	 */
	getConfigValid: ({
		candidates,
		providers,
		hidden = [],
	}: {
		candidates: (zConfig | null | undefined)[];
		providers: ProviderState<ProviderStatus>[];
		hidden?: ModelRef[];
	}): zConfig | null => {
		const models = ModelProviderUtils.getModels({
			providers,
			feature: "language",
		});
		const configs = candidates.filter((config): config is zConfig => !!config);
		const valid = configs.find((config) =>
			models.some(
				(m) => m.provider === config.provider && m.model.name === config.model,
			),
		);
		if (valid) return valid;

		const fallback =
			models.find(
				(m) =>
					!hidden.some(
						(h) => h.provider === m.provider && h.model === m.model.name,
					),
			) ?? models[0];
		if (!fallback) return null;
		const [base] = configs;
		return zConfig.parse({
			...base,
			provider: fallback.provider,
			model: fallback.model.name,
			args: ModelProviderUtils.getArgsValid({
				args: base?.args ?? {},
				modelArgs: fallback.model.args,
			}),
		});
	},

	isModel: (model: string, ...groups: string[]) => {
		// Slash-delimited provider and gateway namespaces are independent of the model ID.
		const terms = modelTerms(model.slice(model.lastIndexOf("/") + 1));
		return groups.some((group) => {
			const expected = modelTerms(group);
			if (!expected.length) return false;

			// Model names may put the version first. Match adjacent terms so a
			// version from another part of the ID cannot complete the name.
			return terms.some((_, index) => {
				const remaining = terms.slice(index, index + expected.length);
				return expected.every((term) => {
					const match = remaining.findIndex(
						(candidate) =>
							candidate === term || candidate.startsWith(`${term}.`),
					);
					if (match === -1) return false;
					remaining.splice(match, 1);
					return true;
				});
			});
		});
	},

	getModelArgs: ({
		temperature = 2,
		tokensOut = 200_000,
	}: {
		temperature?: number | false;
		tokensOut?: number | false;
	}) => {
		const args: zModelArg[] = [
			{
				type: "range",
				name: "tokens-in",
				min: 1_000,
				max: 2_000_000,
				default: 200_000,
			},
		];

		if (tokensOut) {
			args.push({
				type: "range",
				name: "tokens-out",
				min: 1_000,
				max: tokensOut,
				default: 20_000,
			});
		}

		if (temperature) {
			args.push({
				type: "range",
				name: "temperature",
				min: 0,
				max: temperature,
				default: 1,
			});
		}

		return args;
	},

	/** The subset of `args` that `modelArgs` declares and would accept. */
	getArgsValid: ({
		args,
		modelArgs,
	}: {
		args: Record<string, unknown>;
		modelArgs: zModelArg[];
	}) =>
		Object.fromEntries(
			Object.entries(args).filter(([name, value]) => {
				const arg = modelArgs.find((other) => other.name === name);
				if (arg?.type === "list") {
					return typeof value === "string" && arg.values.includes(value);
				}
				if (arg?.type === "range") {
					return (
						typeof value === "number" && value >= arg.min && value <= arg.max
					);
				}
				if (arg?.type === "toggle") {
					return typeof value === "boolean";
				}
				return false;
			}),
		),

	/**
	 * How a Claude model reads images: models from Opus 4.7 and Sonnet 5 on
	 * take up to 2576px and 3.75 MP; earlier ones scale anything past 1568px
	 * and ~1.15 MP down themselves.
	 */
	getClaudeTokens: (model: string): FileProfile["tokens"] => {
		const name = model.toLowerCase().replace(/[+_.:]/g, "-");
		const legacy =
			/claude-[1-3](?!\d)|claude-instant|haiku-4|(?:opus|sonnet)-4(?:-[0-6])?(?!-?\d(?!\d))/.test(
				name,
			);
		return legacy
			? { family: "anthropic" }
			: { family: "anthropic", maxDimension: 2576, maxPixels: 3_750_000 };
	},

	/** How `provider` reads files for `config`'s model. */
	getFileProfile: ({
		provider,
		config,
	}: {
		provider?: Pick<ModelProvider<any>, "getFileProfile">;
		config: zConfig;
	}): FileProfile =>
		provider?.getFileProfile?.({ config }) ?? FileConvertService.defaultProfile,

	/**
	 * A part in forms this model can actually take.
	 *
	 * A file in one of `profile.formats` is passed through untouched — a provider that
	 * reads PDFs natively sees the page as it was laid out, which no conversion
	 * can give back. Anything else is converted to what the model does read:
	 * a document to Markdown, an image to a format it takes, a video to
	 * frames and captions, audio to spectrograms. A model whose image formats
	 * aren't known exactly is given PNG (`FileConvertService.unknownImages`).
	 * An image is scaled down to the largest the model reads.
	 */
	getPartTransformed: async ({
		part,
		profile,
	}: {
		part: zDataPart;
		profile?: FileProfile;
	}): Promise<zDataPart[]> => {
		if (part.type !== "file") return [part];
		return await FileConvertService.toParts({ part, profile });
	},

	applyDefaultArgs: ({
		config,
		args,
	}: {
		config: zConfig;
		args: zModelArg[];
	}) => {
		if (VERBOSE) console.log("[ModelProviderUtils] model args:", args);
		if (config.args === undefined) config.args = {};
		const appliedArgs: Record<string, unknown> = {};
		for (const arg of args) {
			appliedArgs[arg.name] = config.args[arg.name] ?? arg.default;
		}
		config.args = appliedArgs;
		console.log(
			`[ModelProviderUtils] applied args (${Object.keys(config.args).filter((name) => !args.find((arg) => arg.name === name)).length} ignored, ${args.filter((arg) => config.args[arg.name] != null).length} defaults)`,
		);
		return config;
	},

	getSignaturePruned: (
		signature: ReturnType<NonNullable<ModelProvider<any>["getPartSignature"]>>,
	) => {
		if (!signature) return undefined;
		for (const [k, v] of Object.entries(signature)) {
			if (k !== "model" && v !== undefined) return signature;
		}
		return undefined;
	},

	getSignatureReturnPruned: (
		signatureReturn: ReturnType<
			NonNullable<ModelProvider<any>["getPartSignatureReturn"]>
		>,
	) => {
		if (!signatureReturn) return undefined;
		const cleaned: Record<string, any> = {};
		for (const [k, p] of Object.entries(signatureReturn)) {
			if (
				Object.entries(p as Record<string, any>).some(
					([_, v]) => v !== undefined,
				)
			)
				cleaned[k] = p;
		}
		return Object.entries(cleaned).length ? cleaned : undefined;
	},
} as const;
