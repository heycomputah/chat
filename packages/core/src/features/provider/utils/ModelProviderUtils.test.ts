import { describe, expect, it } from "vitest";
import { zConfig } from "#core/features/data/types/message.ts";
import type { zModel } from "#core/features/provider/types/model.ts";
import type {
	ProviderState,
	ProviderStatus,
} from "#core/features/provider/types/provider.ts";
import { ModelProviderUtils } from "#core/features/provider/utils/ModelProviderUtils.ts";

const model = (name: string, features: zModel["features"]): zModel => ({
	name,
	features,
	args: [{ type: "range", name: "tokens-in", min: 1, max: 100, default: 50 }],
});

const providers: ProviderState<ProviderStatus>[] = [
	{
		name: "web",
		type: "web",
		settings: [],
		status: { valid: true },
	},
	{
		name: "a",
		type: "model",
		settings: [],
		status: {
			valid: true,
			models: [model("embed", ["embedding"]), model("chat", ["language"])],
		} as ProviderStatus,
	},
	{
		name: "b",
		type: "model",
		settings: [],
		status: {
			valid: true,
			models: [model("other", ["language", "language:tools"])],
		} as ProviderStatus,
	},
];

const config = (provider: string, model: string, args = {}) =>
	zConfig.parse({ provider, model, args, toolsets: ["shell"] });

describe("ModelProviderUtils.isModel", () => {
	it.each([
		"sonnet-4.6",
		"sonnet-4-6",
		"4-6-sonnet",
		"4.6-sonnet",
		"sonnet_4_6",
		"gateway/anthropic/CLAUDE_SONNET_4_6-preview:free",
		"us.anthropic.claude-sonnet-4-6-20260217-v1:0",
	])("recognizes Sonnet 4.6 in %s", (model) => {
		expect(ModelProviderUtils.isModel(model, "sonnet 4.6")).toBe(true);
	});

	it.each([
		"sonnet-4.60",
		"sonnet-14.6",
		"sonnet-4-preview-6",
		"sonnet-4.5-preview-4.6",
		"sonnet/opus-4.6",
		"sonnetish-4.6",
	])("does not recognize Sonnet 4.6 in %s", (model) => {
		expect(ModelProviderUtils.isModel(model, "sonnet 4.6")).toBe(false);
	});

	it("matches a major version only at the start of a version", () => {
		expect(ModelProviderUtils.isModel("gpt-5.2-2025-12-11", "gpt 5")).toBe(
			true,
		);
		expect(ModelProviderUtils.isModel("gpt-4.5-preview", "gpt 5")).toBe(false);
		expect(ModelProviderUtils.isModel("gpt-4o", "gpt 4")).toBe(false);
	});
});

describe("ModelProviderUtils.getConfigValid", () => {
	it("keeps the first candidate whose model is on offer", () => {
		const chosen = config("b", "other");
		expect(
			ModelProviderUtils.getConfigValid({
				candidates: [null, config("a", "gone"), chosen],
				providers,
			}),
		).toBe(chosen);
	});

	it("moves a removed model onto the first language model, keeping the rest", () => {
		expect(
			ModelProviderUtils.getConfigValid({
				candidates: [config("a", "gone", { "tokens-in": 10, nope: 1 })],
				providers,
			}),
		).toEqual(config("a", "chat", { "tokens-in": 10 }));
	});

	it("falls back from nothing at all, skipping hidden and non-language models", () => {
		expect(
			ModelProviderUtils.getConfigValid({
				candidates: [null, undefined],
				providers,
				hidden: [{ provider: "a", model: "chat" }],
			}),
		).toMatchObject({ provider: "b", model: "other" });
	});

	it("is null when no language model is on offer", () => {
		expect(
			ModelProviderUtils.getConfigValid({
				candidates: [config("a", "chat")],
				providers: providers.slice(0, 1),
			}),
		).toBeNull();
	});
});
