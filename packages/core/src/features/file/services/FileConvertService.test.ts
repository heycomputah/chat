import { FileConvertService } from "#core/features/file/services/FileConvertService.ts";
import { ModelProviderUtils } from "#core/features/provider/utils/ModelProviderUtils.ts";

/** A PNG's header, for an image of this size. */
const png = (width: number, height: number) => {
	const data = new Uint8Array(64);
	data.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
	data.set([0x49, 0x48, 0x44, 0x52], 12);
	new DataView(data.buffer).setUint32(16, width);
	new DataView(data.buffer).setUint32(20, height);
	return Buffer.from(data).toString("base64");
};

const part = {
	type: "file" as const,
	id: "screenshot",
	name: "Screenshot.png",
	mime: "image/png",
	data: png(3024, 1964),
};

describe("FileConvertService.getTokens", () => {
	it("prices an image by its pixels, at the model's own limits", async () => {
		const legacy = await FileConvertService.getTokens({
			part,
			profile: {
				formats: ["image/png"],
				tokens: ModelProviderUtils.getClaudeTokens("claude-sonnet-4-6"),
			},
		});
		expect(legacy).toBeGreaterThan(1_400);
		expect(legacy).toBeLessThanOrEqual(1_600);

		const high = await FileConvertService.getTokens({
			part,
			profile: {
				formats: ["image/png"],
				tokens: ModelProviderUtils.getClaudeTokens("claude-opus-5-5"),
			},
		});
		expect(high).toBeGreaterThan(4_000);
		expect(high).toBeLessThanOrEqual(4_784);
	});
});

describe("ModelProviderUtils.getClaudeTokens", () => {
	it("tells high-resolution Claude models from earlier ones", () => {
		const high = (model: string) =>
			ModelProviderUtils.getClaudeTokens(model).maxDimension === 2576;
		expect(high("claude-opus-4-7")).toBe(true);
		expect(high("claude-opus-4.8")).toBe(true);
		expect(high("claude-opus-5-5")).toBe(true);
		expect(high("claude-sonnet-5")).toBe(true);
		expect(high("claude-fable-5-2")).toBe(true);
		expect(high("anthropic.claude-opus-5-5")).toBe(true);
		expect(high("claude-opus-4-6")).toBe(false);
		expect(high("claude-opus-4-5-20251101")).toBe(false);
		expect(high("claude-sonnet-4-6")).toBe(false);
		expect(high("claude-sonnet-4")).toBe(false);
		expect(high("claude-haiku-4-5")).toBe(false);
		expect(high("claude-3-5-sonnet-latest")).toBe(false);
	});
});
