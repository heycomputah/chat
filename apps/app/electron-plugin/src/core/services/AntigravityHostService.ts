import {
	type AntigravityChannelMessage,
	serveAntigravityHost,
} from "@computah/agents/antigravity";
import type {
	DesktopHandlers,
	DesktopSend,
} from "#app-electron-plugin/core/types/plugin.ts";
import { AntigravityRunService } from "#client/features/agent/services/AntigravityRunService.ts";

/**
 * Antigravity, run in the main process on the user's installed `agy`. The
 * provider runs in the webview and reaches it over one channel: its messages
 * come in as `antigravity` requests, the host's go out as `antigravity`.
 */
export const AntigravityHostService = {
	create: ({ send }: { send: DesktopSend }): DesktopHandlers<"antigravity"> => {
		const handlers = new Set<(message: AntigravityChannelMessage) => void>();
		serveAntigravityHost(AntigravityRunService, {
			post: (message) => send.antigravity(message),
			listen: (handler) => {
				handlers.add(handler);
				return () => handlers.delete(handler);
			},
		});
		return {
			antigravity: async (message) => {
				for (const handler of handlers) handler(message);
			},
		};
	},
};
