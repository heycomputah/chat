import {
	appendLog,
	type ConsoleLog,
} from "#client/core/stores/useConsoleStore.ts";
import { LogUtils } from "#client/core/utils/LogUtils.ts";

const compact = (value: unknown) => LogUtils.compact([value]).data[0];

describe("LogUtils.compact", () => {
	it("copies small values as they are", () => {
		const value = {
			a: [1, "two", null, undefined, true],
			b: { c: new Map([["k", 1]]) },
		};
		expect(compact(value)).toEqual(value);
		expect(compact(value)).not.toBe(value);
		const date = new Date();
		expect(compact(date)).toBe(date);
	});

	it("leaves out attachments, as bytes or as text", () => {
		const message = {
			data: [
				[
					{ type: "file", data: new Uint8Array(3 * 1024 * 1024) },
					{ type: "file", data: "A".repeat(1_000_000) },
					{ type: "file", data: new Blob(["abc"], { type: "image/png" }) },
				],
			],
		};
		const { data, size } = LogUtils.compact([message]);
		expect(size).toBeLessThan(6_000);
		expect(data).toEqual([
			{
				data: [
					[
						{ type: "file", data: "[Uint8Array 3.0 MB]" },
						{
							type: "file",
							data: `${"A".repeat(5_000)}… (995000 more characters)`,
						},
						{ type: "file", data: "[Blob image/png 3 B]" },
					],
				],
			},
		]);
	});

	it("bounds long lists, deep nesting and cycles", () => {
		const { data, size } = LogUtils.compact([
			Array.from({ length: 1_000_000 }, (_, i) => i),
		]);
		expect(size).toBeLessThanOrEqual(50_008);
		expect((data[0] as unknown[]).at(-1)).toMatch(/^… \(\d+ more\)$/);

		const cycle: Record<string, unknown> = { shared: [{}] };
		cycle.self = cycle;
		cycle.again = cycle.shared;
		expect(compact(cycle)).toEqual({
			shared: [{}],
			self: "[Circular]",
			again: [{}],
		});

		let deep: unknown = "end";
		for (let i = 0; i < 10_000; i++) deep = { deep };
		expect(JSON.stringify(compact(deep))).toContain("[…]");
	});

	it("keeps errors as errors, without what they carry in full", () => {
		const error = Object.assign(
			new TypeError("no", { cause: new Error("why") }),
			{
				body: "x".repeat(100_000),
			},
		);
		const copy = compact(error) as typeof error;
		expect(copy).toBeInstanceOf(Error);
		expect(copy.name).toBe("TypeError");
		expect(copy.message).toBe("no");
		expect(copy.stack).toBe(error.stack);
		expect((copy.cause as Error).message).toBe("why");
		expect(copy.body.length).toBeLessThan(6_000);
	});
});

describe("appendLog", () => {
	const log = (data: unknown) => ({
		time: "",
		level: "log" as const,
		data: [data],
	});

	it("drops the oldest lines past the count", () => {
		let logs: ConsoleLog[] = [];
		for (let i = 0; i < 5; i++) logs = appendLog(logs, log(i), 3);
		expect(logs.map((l) => l.data[0])).toEqual([2, 3, 4]);
	});

	it("drops the oldest lines past the total size", () => {
		const large = Array.from({ length: 20 }, () => "x".repeat(5_000));
		let logs: ConsoleLog[] = [];
		for (let i = 0; i < 300; i++) logs = appendLog(logs, log(large));
		const total = logs.reduce((sum, l) => sum + l.size, 0);
		expect(logs.length).toBeLessThan(300);
		expect(total).toBeGreaterThan(7_000_000);
		expect(total).toBeLessThanOrEqual(8_000_000);
	});
});
