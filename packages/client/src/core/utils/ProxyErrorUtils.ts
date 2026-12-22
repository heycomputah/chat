/** tRPC's error keys and JSON-RPC codes for the statuses a proxy returns. */
const keys: Record<number, [key: string, code: number]> = {
	401: ["UNAUTHORIZED", -32001],
	403: ["FORBIDDEN", -32003],
	404: ["NOT_FOUND", -32004],
	408: ["TIMEOUT", -32008],
	413: ["PAYLOAD_TOO_LARGE", -32013],
	429: ["TOO_MANY_REQUESTS", -32029],
	502: ["BAD_GATEWAY", -32603],
	503: ["SERVICE_UNAVAILABLE", -32603],
	504: ["GATEWAY_TIMEOUT", -32603],
	524: ["GATEWAY_TIMEOUT", -32603],
};

const toKey = (status: number): [string, number] =>
	keys[status] ??
	(status >= 500
		? ["BAD_GATEWAY", -32603]
		: status >= 400
			? ["BAD_REQUEST", -32600]
			: ["BAD_GATEWAY", -32603]);

/** A Cloudflare error, as RFC 9457 problem details (sent for `Accept: application/json`). */
type Problem = { title?: string; detail?: string; retry_after?: number };

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Something between the client and the server, such as Cloudflare or nginx,
 * can answer for it: an HTML error page, or Cloudflare's own JSON. tRPC can
 * parse neither, so the call fails with a JSON syntax error that hides the
 * status. This rewrites any response that isn't the server's into a tRPC error
 * with the real status, so callers and retries see what actually happened.
 */
export const ProxyErrorUtils = {
	normalize: async (response: Response): Promise<Response> => {
		const json = response.headers
			.get("content-type")
			?.includes("application/json");
		if (response.ok && json) return response;

		const text = await response.text();
		let body: unknown;
		try {
			body = JSON.parse(text);
		} catch {}
		if (
			isObject(body) &&
			("error" in body || ("result" in body && response.ok))
		)
			return new Response(text, {
				status: response.status,
				statusText: response.statusText,
				headers: response.headers,
			});

		// A success the server didn't send (an HTML page) is a bad gateway too.
		const status = response.ok ? 502 : response.status;
		const problem: Problem = isObject(body) ? body : {};
		const [key, code] = toKey(status);
		const message =
			[problem.title, problem.detail].filter(Boolean).join(": ") ||
			`${status} ${response.statusText || key} from a proxy`;
		const retryAfter =
			problem.retry_after ??
			(Number(response.headers.get("retry-after")) || undefined);
		return new Response(
			JSON.stringify({
				error: {
					json: {
						message,
						code,
						data: { code: key, httpStatus: status, proxy: true, retryAfter },
					},
				},
			}),
			{ status, headers: { "content-type": "application/json" } },
		);
	},
} as const;
