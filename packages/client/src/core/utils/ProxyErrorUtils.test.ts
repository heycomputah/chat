import { createTRPCClient, httpLink, TRPCClientError } from "@trpc/client";
import { describe, expect, it } from "vitest";
import { ProxyErrorUtils } from "#client/core/utils/ProxyErrorUtils.ts";
import { RetryUtils } from "#client/core/utils/RetryUtils.ts";
import { JsonService } from "#core/core/services/JsonService.ts";
import type { ApiRouter } from "#server/core/utils/ApiRouter.ts";

const nginx502 = () =>
	new Response(
		"<html><head><title>502 Bad Gateway</title></head><body>nginx</body></html>",
		{
			status: 502,
			statusText: "Bad Gateway",
			headers: { "content-type": "text/html" },
		},
	);
const cloudflare522 = () =>
	new Response(
		JSON.stringify({
			type: "https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-522/",
			title: "Error 522: Connection timed out",
			status: 522,
			cloudflare_error: true,
			retryable: true,
			retry_after: 120,
		}),
		{
			status: 522,
			headers: { "content-type": "application/json; charset=utf-8" },
		},
	);

/** Calls a query through a real `httpLink` that receives `response`. */
const call = async (response: () => Response) => {
	const api = createTRPCClient<ApiRouter>({
		links: [
			httpLink({
				url: "http://test/@/api",
				transformer: JsonService.transformer,
				methodOverride: "POST",
				fetch: async () => ProxyErrorUtils.normalize(response()),
			}),
		],
	});
	try {
		await api.web.search.query({ query: "x", maxResults: 1 });
	} catch (error) {
		return error as TRPCClientError<ApiRouter>;
	}
	throw new Error("expected the call to fail");
};

describe("ProxyErrorUtils", () => {
	it("turns an nginx HTML error page into a tRPC error", async () => {
		const error = await call(nginx502);
		expect(error).toBeInstanceOf(TRPCClientError);
		expect(error.data).toMatchObject({
			code: "BAD_GATEWAY",
			httpStatus: 502,
			proxy: true,
		});
		expect(error.message).toBe("502 Bad Gateway from a proxy");
	});

	it("keeps Cloudflare's status and details", async () => {
		const error = await call(cloudflare522);
		expect(error.data).toMatchObject({ httpStatus: 522, retryAfter: 120 });
		expect(error.message).toBe("Error 522: Connection timed out");
		expect(
			RetryUtils.shouldRetry({
				op: { type: "query", path: "web.search", input: {} },
				error,
				attempts: 1,
			}),
		).toBe(true);
	});

	it("treats a non-JSON success as a bad gateway", async () => {
		const error = await call(
			() =>
				new Response("<!doctype html>", {
					headers: { "content-type": "text/html" },
				}),
		);
		expect(error.data).toMatchObject({ httpStatus: 502 });
	});

	it("passes the server's own responses through", async () => {
		const ok = new Response("{}", {
			headers: { "content-type": "application/json" },
		});
		expect(await ProxyErrorUtils.normalize(ok)).toBe(ok);
		const shaped = JSON.stringify({
			error: {
				json: {
					message: "nope",
					code: -32004,
					data: { code: "NOT_FOUND", httpStatus: 404 },
				},
			},
		});
		const error = await call(
			() =>
				new Response(shaped, {
					status: 404,
					headers: { "content-type": "application/json" },
				}),
		);
		expect(error.message).toBe("nope");
		expect(error.data).toMatchObject({ code: "NOT_FOUND", httpStatus: 404 });
		expect(error.data).not.toHaveProperty("proxy");
	});
});
