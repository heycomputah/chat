import {
	request as httpRequest,
	type IncomingMessage,
	type ServerResponse,
} from "node:http";
import { request as httpsRequest } from "node:https";
import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import { AuthService } from "#server/core/services/AuthService.ts";
import { AuthServer } from "#server/core/utils/AuthServer.ts";
import {
	BlockedHostError,
	HostUtils,
} from "#server/features/proxy/utils/HostUtils.ts";
import { UsageService } from "#server/features/user/services/UsageService.ts";

const respond = (res: ServerResponse, status: number, message: string) => {
	if (res.headersSent) {
		res.end();
		return;
	}
	res.writeHead(status, { "Content-Type": "text/plain" });
	res.end(message);
};

const fail = (res: ServerResponse, error: unknown) => {
	console.error("[McpService] relay failed:", error);
	if (error instanceof BlockedHostError) respond(res, 403, error.message);
	else respond(res, 502, "Bad Gateway");
};

/**
 * A thin wrapper around MCP streams, preventing CORS errors. Only for signed-in
 * users, and only to public hosts: it makes requests from inside our network.
 */
export const McpService = {
	/**
	 * Whether the caller is signed in to an account that isn't anonymous. The
	 * session comes in a header of its own, as `Authorization` is the MCP
	 * server's. Cookies don't count: any site can have a browser send those.
	 */
	authorize: async (authorization: string | string[] | undefined) => {
		if (typeof authorization !== "string") return "unauthenticated";
		const session = await AuthServer.api.getSession({
			headers: AuthService.headers({ authorization }),
		});
		if (!session?.user) return "unauthenticated";
		return (await UsageService.isAnonymous(session.user))
			? "anonymous"
			: "authorized";
	},

	handle: async (req: IncomingMessage, res: ServerResponse) => {
		try {
			const {
				[CommonUtils.mcpHeaders.url]: target,
				[CommonUtils.mcpHeaders.authorization]: authorization,
				// The browser's cookies for this site are never the MCP server's.
				cookie: _cookie,
				...headers
			} = req.headers;

			const access = await McpService.authorize(authorization);
			if (access === "unauthenticated")
				return respond(res, 401, "Not authenticated");
			if (access === "anonymous")
				return respond(res, 403, "Sign in to use the MCP relay");

			if (typeof target !== "string" || !URL.canParse(target))
				return respond(res, 400, "Invalid MCP server URL");
			const url = new URL(target);

			const extraPath = req.url?.replace(CommonUtils.endpoints.mcp, "") ?? "";
			url.pathname = url.pathname + extraPath;

			const chunks: Buffer[] = [];
			req.on("data", (c) => chunks.push(c as Buffer));
			req.on("end", () => {
				McpService.forward(
					url,
					req.method ?? "GET",
					headers,
					Buffer.concat(chunks),
					res,
				);
			});
			req.on("error", (error) => {
				console.error(error);
				respond(res, 400, "Bad Request");
			});
		} catch (error) {
			console.error(error);
			respond(res, 500, "Internal Server Error");
		}
	},
	forward: (
		url: URL,
		method: string,
		headers: Record<string, any>,
		body: Buffer,
		res: ServerResponse,
		redirectsLeft = 5,
	) => {
		// Every hop comes through here, so a redirect can't lead inside either.
		try {
			HostUtils.assertPublic(url);
		} catch (error) {
			return fail(res, error);
		}

		const request = url.protocol === "https:" ? httpsRequest : httpRequest;

		console.log(
			`proxying http via backend: ${url.hostname}:${url.port}${url.pathname + url.search}`,
		);

		const proxy = request(
			{
				hostname: HostUtils.getHostname(url),
				lookup: HostUtils.lookup,
				port: url.port || (url.protocol === "https:" ? 443 : 80),
				path: url.pathname + url.search,
				auth: url.username
					? `${url.username}:${decodeURIComponent(url.password)}`
					: undefined,
				headers: { ...headers, host: url.host }, // rewrite host to upstream
				method,
			},
			(proxyRes: IncomingMessage) => {
				const { statusCode, headers: proxyHeaders } = proxyRes;

				// Ensure all mcp headers are available
				const MCP_HEADERS = [
					"mcp-session-id",
					"mcp-protocol-version",
					"mcp-method",
					"mcp-name",
				];
				const exposed = new Set(
					(proxyHeaders["access-control-expose-headers"] ?? "")
						.split(",")
						.map((h) => h.trim().toLowerCase())
						.filter(Boolean),
				);
				for (const h of MCP_HEADERS) exposed.add(h);
				proxyHeaders["access-control-expose-headers"] = [...exposed].join(", ");

				// Fix nginx header conflict
				delete proxyHeaders["content-length"];
				delete proxyHeaders["transfer-encoding"];

				// Would be set on this site, not on the MCP server's
				delete proxyHeaders["set-cookie"];

				if (
					(statusCode === 301 ||
						statusCode === 302 ||
						statusCode === 307 ||
						statusCode === 308) &&
					proxyHeaders.location &&
					redirectsLeft > 0
				) {
					proxyRes.resume(); // drain so the socket is released
					if (!URL.canParse(proxyHeaders.location, url))
						return respond(res, 502, "Bad Gateway");
					const next = new URL(proxyHeaders.location, url); // handles relative locations
					// 307/308 must preserve method+body; 301/302 conventionally collapse to GET
					const nextMethod =
						statusCode === 307 || statusCode === 308 ? method : "GET";
					const nextBody = nextMethod === "GET" ? Buffer.alloc(0) : body;
					McpService.forward(
						next,
						nextMethod,
						headers,
						nextBody,
						res,
						redirectsLeft - 1,
					);
					return;
				}

				console.log(`returning http response:`, statusCode, proxyHeaders);

				res.writeHead(statusCode ?? 200, proxyHeaders);
				proxyRes.pipe(res);
			},
		);

		proxy.on("error", (error) => fail(res, error));

		console.log(
			`sending http request:`,
			method,
			url.pathname + url.search,
			body.length,
			// Their values can be the user's credentials.
			Object.keys(headers),
		);

		if (body.length) proxy.write(body);
		proxy.end();
	},
} as const;
