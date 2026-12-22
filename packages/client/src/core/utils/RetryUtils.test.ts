import { TRPCClientError } from "@trpc/client";
import { describe, expect, it } from "vitest";
import { RetryUtils } from "#client/core/utils/RetryUtils.ts";

const network = TRPCClientError.from(new TypeError("fetch failed"));
const proxyPage = TRPCClientError.from(new SyntaxError("Unexpected token <"));
const aborted = TRPCClientError.from(
	Object.assign(new Error("aborted"), { name: "AbortError" }),
);
const serverError = (httpStatus: number) =>
	TRPCClientError.from({
		error: { message: "x", code: -32603, data: { httpStatus } },
	});

const query = { type: "query", path: "web.search", input: {} } as const;
const save = {
	type: "mutation",
	path: "message.updateMessage",
	input: { data: [] },
} as const;

describe("RetryUtils", () => {
	it("retries queries the server never answered", () => {
		for (const error of [network, proxyPage, serverError(502)])
			expect(RetryUtils.shouldRetry({ op: query, error, attempts: 1 })).toBe(
				true,
			);
	});

	it("does not retry the server's own errors or aborts", () => {
		for (const error of [serverError(500), serverError(400), aborted])
			expect(RetryUtils.shouldRetry({ op: query, error, attempts: 1 })).toBe(
				false,
			);
	});

	it("retries only idempotent mutations", () => {
		const retry = (op: Parameters<typeof RetryUtils.isRetryable>[0]) =>
			RetryUtils.shouldRetry({ op, error: network, attempts: 1 });
		expect(retry(save)).toBe(true);
		expect(retry({ ...save, input: { appendMetadata: [{}] } })).toBe(false);
		expect(retry({ ...save, path: "message.createMessage" })).toBe(false);
		expect(
			retry({ type: "subscription", path: "chat.onEvent", input: {} }),
		).toBe(false);
	});

	it("gives up after the last attempt", () => {
		expect(
			RetryUtils.shouldRetry({
				op: query,
				error: network,
				attempts: RetryUtils.attempts,
			}),
		).toBe(false);
	});
});
