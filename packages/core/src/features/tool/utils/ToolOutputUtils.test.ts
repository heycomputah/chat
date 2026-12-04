import { ToolOutputUtils } from "#core/features/tool/utils/ToolOutputUtils.ts";

describe("ToolOutputUtils.collect", () => {
	it("keeps everything while it fits", () => {
		const output = ToolOutputUtils.collect(10);
		output.push("hello ");
		output.push("world");
		expect(output.text()).toBe("hello world");
	});

	it("keeps the head and tail of output that never stops", () => {
		const output = ToolOutputUtils.collect(10);
		output.push("0123456789");
		for (let i = 0; i < 10_000; i++) output.push("x".repeat(100));
		output.push("abcdefghij");

		const text = output.text();
		expect(text.startsWith("0123456789\n[… ")).toBe(true);
		expect(text.endsWith("…]\nxxxxxxxxxxabcdefghij")).toBe(true);
		expect(text.length).toBeLessThan(100);
	});
});

describe("ToolOutputUtils.getPlain", () => {
	it("drops colour, cursor and title escapes", () => {
		expect(
			ToolOutputUtils.getPlain(
				"\u001B[1m\u001B[32m✓\u001B[39m passed\u001B[0m\u001B[?25l\u001B]0;title\u0007\u001B(B",
			),
		).toBe("✓ passed");
	});

	it("keeps lines, and only the last redraw of each", () => {
		expect(
			ToolOutputUtils.getPlain("one\r\n10%\r50%\r100%\ntwo\r\n\r\nthree"),
		).toBe("one\n100%\ntwo\n\nthree");
	});
});

describe("ToolOutputUtils.getCap", () => {
	it("keeps short items whole and cuts the longest to one length", () => {
		expect(ToolOutputUtils.getCap([10, 20, 1_000, 2_000], 530)).toBe(250);
		expect(ToolOutputUtils.getCap([10, 20], 100)).toBe(20);
		expect(ToolOutputUtils.getCap([], 100)).toBe(0);
	});
});

describe("ToolOutputUtils.getPartsBounded", () => {
	const size = (parts: { type: string; value?: unknown }[]) =>
		parts.reduce(
			(total, part) =>
				total +
				(part.type === "text"
					? String(part.value).length
					: JSON.stringify(part.value).length),
			0,
		);

	it("returns a result that fits unchanged", () => {
		const parts = [{ type: "text" as const, value: "hello" }];
		expect(ToolOutputUtils.getPartsBounded(parts, 100)).toBe(parts);
	});

	it("bounds the sum of many parts, not each part", () => {
		// The shape of a commit list whose messages carry whole changelogs.
		const parts = Array.from({ length: 100 }, (_, i) => ({
			type: "json" as const,
			value: {
				sha: `sha${i}`,
				html_url: `https://github.com/acme/tool/commit/sha${i}`,
				message: `Bump dep ${i}\n\n${"changelog ".repeat(2_000)}`,
			},
		}));
		const bounded = ToolOutputUtils.getPartsBounded(parts, 50_000);

		expect(size(bounded)).toBeLessThanOrEqual(50_000);
		expect(size(bounded)).toBeGreaterThan(40_000);
		expect(bounded).toHaveLength(100);
		for (const [i, part] of bounded.entries()) {
			const value = part.value as Record<string, string>;
			expect(value.sha).toBe(`sha${i}`);
			expect(value.html_url).toBe(parts[i].value.html_url);
			expect(value.message.startsWith(`Bump dep ${i}\n\n`)).toBe(true);
			expect(value.message).toMatch(/more characters\]$/);
		}
	});

	it("keeps the head and tail of long text", () => {
		const text = `start${"x".repeat(10_000)}end`;
		const [part] = ToolOutputUtils.getPartsBounded(
			[{ type: "text" as const, value: text }],
			1_000,
		);
		expect(part.value.length).toBeLessThanOrEqual(1_000);
		expect(part.value.startsWith("start")).toBe(true);
		expect(part.value.endsWith("end")).toBe(true);
	});

	it("drops trailing parts when even short strings don't fit", () => {
		const parts = Array.from({ length: 1_000 }, (_, i) => ({
			type: "json" as const,
			value: { index: i },
		}));
		const bounded = ToolOutputUtils.getPartsBounded(parts, 1_000);

		expect(size(bounded)).toBeLessThanOrEqual(1_000);
		expect(bounded[0]).toEqual(parts[0]);
		expect(bounded.at(-1)).toMatchObject({
			type: "text",
			value: expect.stringMatching(/^\[\d+ more parts of this result omitted/),
		});
	});

	it("leaves files alone", () => {
		const file = {
			type: "file" as const,
			mime: "image/png",
			data: "A".repeat(10_000),
		};
		const parts = [file, { type: "text" as const, value: "y".repeat(5_000) }];
		const bounded = ToolOutputUtils.getPartsBounded(parts as never, 1_000);
		expect(bounded[0]).toBe(file);
	});

	it("is deterministic", () => {
		const parts = [
			{ type: "text" as const, value: "a".repeat(5_000) },
			{ type: "json" as const, value: { b: "b".repeat(5_000), c: [1, 2] } },
		];
		expect(ToolOutputUtils.getPartsBounded(parts, 2_000)).toEqual(
			ToolOutputUtils.getPartsBounded(parts, 2_000),
		);
	});
});
