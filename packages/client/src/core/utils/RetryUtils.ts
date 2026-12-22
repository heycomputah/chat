import type { Operation, TRPCClientError } from "@trpc/client";

/** Mutations that are safe to send twice: they set state by id. */
const idempotentMutations = new Set(["message.updateMessage"]);

// Gateway errors, and Cloudflare's for an origin it couldn't reach (520-524,
// 530); 525 and 526 are TLS misconfiguration, which retrying won't fix.
const statuses = new Set([502, 503, 504, 520, 521, 522, 523, 524, 530]);

/**
 * Retries calls that failed because the server was briefly unreachable, such
 * as a restart behind the reverse proxy: a dropped connection (no tRPC error
 * shape), or a gateway status, which `ProxyErrorUtils` keeps from a proxy's
 * error page. The server's other errors are final. Mutations retry only when sending them twice is harmless.
 */
export const RetryUtils = {
	attempts: 8,

	/** 1 s, 2 s, 4 s, then 5 s: about 27 s in all, longer than a restart takes. */
	delay: (attempt: number) => Math.min(500 * 2 ** attempt, 5_000),

	isTransient: (error: TRPCClientError<any>) => {
		if (error.cause?.name === "AbortError") return false;
		const status = error.data?.httpStatus;
		return error.data == null || statuses.has(status);
	},

	isRetryable: (op: Pick<Operation, "type" | "path" | "input">) => {
		if (op.type === "query") return true;
		if (op.type !== "mutation" || !idempotentMutations.has(op.path))
			return false;
		const input = op.input as { appendMetadata?: unknown[] } | undefined;
		return !input?.appendMetadata?.length;
	},

	shouldRetry: ({
		op,
		error,
		attempts,
	}: {
		op: Pick<Operation, "type" | "path" | "input">;
		error: TRPCClientError<any>;
		attempts: number;
	}) =>
		attempts < RetryUtils.attempts &&
		RetryUtils.isRetryable(op) &&
		RetryUtils.isTransient(error),
} as const;
