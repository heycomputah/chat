import { homedir } from "node:os";
import { join } from "node:path";
import type { AntigravityHost } from "@computah/agents/antigravity";
import {
	type AntigravityLocalHostSettings,
	createLocalHost,
} from "@computah/agents/antigravity/local";
import { NodeShellService } from "#client/features/shell/services/NodeShellService.ts";

const settings: AntigravityLocalHostSettings = {
	/** The user's login shell, so `agy` finds what their terminal would. */
	env: () => NodeShellService.env({ login: true }),
	clientInfo: { name: "computah", version: "1" },
};

/** Bare, in a directory of its own: none of the user's setup applies. */
const bare = createLocalHost(settings);
/** With its own prompt, on the user's own rules, skills and MCP servers. */
const native = createLocalHost({
	...settings,
	geminiDir: join(homedir(), ".gemini"),
});

/**
 * Antigravity on the user's installed `agy` and its own sign-in, in this
 * process: the CLI's own, the desktop app's main process. Node and Bun only.
 * Its setup is read from a directory chosen per host, so there are two: the
 * agent's profile says which runs it. Computah's tools are served by one.
 */
export const AntigravityRunService: AntigravityHost = {
	...bare,
	request: (profile, method, params) =>
		(profile.preset ? native : bare).request(profile, method, params),
	notify: (profile, method, params) =>
		(profile.preset ? native : bare).notify(profile, method, params),
	// The one that runs no such server ignores it.
	respond: async (server, id, response) => {
		await bare.respond(server, id, response);
		await native.respond(server, id, response);
	},
	listen: (handler) => {
		const stops = [bare.listen(handler), native.listen(handler)];
		return () => {
			for (const stop of stops) stop();
		};
	},
};
