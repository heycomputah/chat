import { AFMService } from "#cli/core/services/AFMService.ts";
import { StorageService } from "#cli/core/services/StorageService.ts";
import { TokenService } from "#cli/core/services/TokenService.ts";
import { createClient } from "#client/client.ts";
import { AntigravityRunService } from "#client/features/agent/services/AntigravityRunService.ts";
import { ClaudeCodeRunService } from "#client/features/agent/services/ClaudeCodeRunService.ts";
import { CodexRunService } from "#client/features/agent/services/CodexRunService.ts";
import { ComputahHostService } from "#client/features/agent/services/ComputahHostService.ts";
import { CursorRunService } from "#client/features/agent/services/CursorRunService.ts";
import { NodeTransportService } from "#client/features/agent/services/NodeTransportService.ts";
import { FfmpegHostService } from "#client/features/file/services/FfmpegHostService.ts";
import { LaunchHostService } from "#client/features/launch/services/LaunchHostService.ts";
import { NodeShellService } from "#client/features/shell/services/NodeShellService.ts";
import type { CodeWorker } from "#core/core/utils/CodeUtils.ts";
import { createAntigravityProvider } from "#core/features/provider/providers/model/AntigravityProvider.ts";
import { createClaudeCodeProvider } from "#core/features/provider/providers/model/ClaudeCodeProvider.ts";
import { createCodexProvider } from "#core/features/provider/providers/model/CodexProvider.ts";
import { createCursorProvider } from "#core/features/provider/providers/model/CursorProvider.ts";
import type { ProviderState } from "#core/features/provider/types/provider.ts";
import { EditorInputService } from "#tui/features/editor/services/EditorInputService.ts";

/** Claude Code on the user's own sign-in, run in this process. */
const claudeCode = createClaudeCodeProvider(ClaudeCodeRunService);
/** Codex on the user's own sign-in, run in this process. */
const codex = createCodexProvider(CodexRunService);
const cursor = createCursorProvider(CursorRunService, CursorRunService.signIn);
/** Antigravity on the user's own sign-in, run in this process. */
const antigravity = createAntigravityProvider(AntigravityRunService);

/** The agents and models that run on this machine. */
const getProviders = () => [
	...AFMService.getProviders(),
	claudeCode,
	codex,
	cursor,
	antigravity,
];

export const client = createClient({
	env: {
		VITE_SERVER_URL: String(process.env.VITE_SERVER_URL),
		VITE_SERVER_PORT: String(process.env.VITE_SERVER_PORT),
		VITE_WEB_URL: String(process.env.VITE_WEB_URL),
		VITE_WEB_PORT: String(process.env.VITE_WEB_PORT),
		DEV: String(process.env.DEV),
		DEV_HOST: String(process.env.DEV_HOST),
		DEV_ENV: String(process.env.DEV_ENV),
	},
	getToken: () => TokenService.get(),
	setToken: (token) => TokenService.set(token),
	getStorage: (key) => StorageService.get(key),
	setStorage: (key, value) => StorageService.set(key, value),
	highlighter: () => {
		// Bun's Web Worker (the CLI is typed against Node, not Bun)
		const { Worker } = globalThis as unknown as {
			Worker: new (url: URL) => CodeWorker & { unref: () => void };
		};
		// built beside the bundle (`scripts/compile.ts`); `import.meta.url` is
		// the bundle's, in `dist/` and in a compiled binary alike
		const worker = new Worker(new URL("./highlight.js", import.meta.url));
		// an idle highlighter shouldn't keep the CLI from exiting
		worker.unref();
		return worker;
	},
	transports: NodeTransportService.create(),
	providers: {
		getModelProviders: async () => {
			return getProviders();
		},
		getProviderStates: async ({ user }) => {
			return (await Promise.all(
				getProviders().map(async (provider) => ({
					...provider,
					status: await provider.getStatus({ user }),
				})),
			)) satisfies ProviderState<any>[];
		},
	},
	input: EditorInputService,
	shell: NodeShellService.create(),
	computah: ComputahHostService.create(),
	launch: LaunchHostService.create(),
	ffmpeg: FfmpegHostService.create(),
	desktop: true,
});
