import {
	createServer,
	type IncomingHttpHeaders,
	type RequestListener,
	type Server,
} from "node:http";
import type { AddressInfo } from "node:net";
import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import { McpService } from "#server/features/proxy/services/McpService.ts";
import { HostUtils } from "#server/features/proxy/utils/HostUtils.ts";
import { testClient } from "#server/tests.ts";

const anonymous = testClient();
const signedIn = testClient();

const servers: Server[] = [];
const listen = async (handler: RequestListener) => {
	const server = createServer(handler);
	servers.push(server);
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

let relay: string;
let upstream: string;
let received: { headers: IncomingHttpHeaders; body: string }[] = [];

beforeAll(async () => {
	await db.orm.public.User.where({ id: signedIn.user.id }).updateFirst({
		isAnonymous: false,
	});
	relay = await listen((req, res) => void McpService.handle(req, res));
	upstream = await listen(async (req, res) => {
		let body = "";
		for await (const chunk of req) body += chunk;
		received.push({ headers: req.headers, body });
		if (req.url === "/redirect")
			res.writeHead(307, { Location: "http://169.254.169.254/" }).end();
		else
			res
				.writeHead(200, { "Set-Cookie": "a=b", "Mcp-Session-Id": "session" })
				.end("hello");
	});
});

afterAll(() => {
	for (const server of servers) server.close();
});

beforeEach(() => {
	received = [];
});
afterEach(() => void vi.restoreAllMocks());

const send = (headers: Record<string, string>) =>
	fetch(`${relay}${CommonUtils.endpoints.mcp}`, {
		method: "POST",
		body: "ping",
		headers,
	});

const as = ({ session }: typeof signedIn) => ({
	"X-Computah-Authorization": `Bearer ${session.token}`,
});

/** Lets the relay reach the upstream here, but nothing else that is local. */
const allowUpstream = () => {
	const { assertPublic } = HostUtils;
	vi.spyOn(HostUtils, "assertPublic").mockImplementation((url) => {
		if (url.origin !== upstream) assertPublic(url);
	});
};

describe("McpService", () => {
	it("refuses callers without an account of their own", async () => {
		allowUpstream();
		const target = { "X-Mcp-Url": upstream };
		expect((await send(target)).status).toBe(401);
		// Neither the MCP server's credentials nor a cookie is a session.
		for (const name of ["Authorization", "Cookie"])
			expect(
				(
					await send({
						...target,
						[name]: `Bearer ${signedIn.session.token}`,
					})
				).status,
			).toBe(401);
		expect((await send({ ...target, ...as(anonymous) })).status).toBe(403);
		expect(received).toEqual([]);
	});

	it("relays without the session or cookies, either way", async () => {
		allowUpstream();
		const response = await send({
			...as(signedIn),
			"X-Mcp-Url": upstream,
			Authorization: "Bearer theirs",
			Cookie: "session=secret",
		});
		expect(response.status).toBe(200);
		expect(await response.text()).toBe("hello");
		expect(response.headers.get("mcp-session-id")).toBe("session");
		expect(response.headers.get("set-cookie")).toBeNull();
		const [{ headers, body }] = received;
		expect(body).toBe("ping");
		expect(headers.authorization).toBe("Bearer theirs");
		expect(headers).not.toHaveProperty("cookie");
		expect(headers).not.toHaveProperty("x-computah-authorization");
		expect(headers).not.toHaveProperty("x-mcp-url");
	});

	it("refuses local hosts, directly or by a redirect", async () => {
		const direct = await send({ ...as(signedIn), "X-Mcp-Url": upstream });
		expect(direct.status).toBe(403);
		expect(received).toEqual([]);

		allowUpstream();
		const redirected = await send({
			...as(signedIn),
			"X-Mcp-Url": `${upstream}/redirect`,
		});
		expect(received).toHaveLength(1);
		expect(redirected.status).toBe(403);
	});

	it("refuses an invalid URL", async () => {
		expect((await send(as(signedIn))).status).toBe(400);
		expect(
			(await send({ ...as(signedIn), "X-Mcp-Url": "nonsense" })).status,
		).toBe(400);
	});
});
