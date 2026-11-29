import {
	autoFfmpeg,
	type Ffmpeg,
	type InstallProgress,
	wasmFfmpeg,
	zFfmpegStatus,
	zInstallResult,
	zMediaResult,
} from "@computah/files";
import type {
	ClientFfmpeg,
	FfmpegRequest,
} from "#client/features/file/types/ffmpeg.ts";
import { CommonUtils } from "#core/core/utils/CommonUtils.ts";

/**
 * ffmpeg for a runtime that cannot run the machine's, as the desktop app's
 * webview cannot: the machine's is carried to a host that can
 * (`FfmpegHostService.serve`), and WebAssembly is used where it has none.
 * What comes back is checked, as what went was on the other side.
 */
export const FfmpegRemoteService = {
	create: ({
		call,
	}: {
		call: (request: FfmpegRequest) => Promise<unknown>;
	}) => {
		const listeners = new Map<string, (progress: InstallProgress) => void>();

		const native: Ffmpeg = {
			kind: "remote",
			status: async (options) => {
				const refresh = options?.refresh;
				try {
					return zFfmpegStatus.parse(await call({ method: "status", refresh }));
				} catch (error) {
					return {
						available: false,
						kind: "remote",
						error: `The app's ffmpeg could not be reached: ${error instanceof Error ? error.message : String(error)}`,
					};
				}
			},
			install: async (options) => {
				const onProgress = options?.onProgress;
				const id = CommonUtils.getRandomId();
				if (onProgress) listeners.set(id, onProgress);
				try {
					return zInstallResult.parse(await call({ method: "install", id }));
				} finally {
					listeners.delete(id);
				}
			},
			process: async (request, options) => {
				options?.signal?.throwIfAborted();
				return zMediaResult.parse(await call({ method: "process", request }));
			},
			close: async () => {},
		};

		const ffmpeg: ClientFfmpeg = {
			native,
			ffmpeg: autoFfmpeg([native, wasmFfmpeg()]),
		};

		return {
			ffmpeg,
			/** Install progress the host sent back, for the call it belongs to. */
			progress: ({ id, progress }: { id: string; progress: InstallProgress }) =>
				listeners.get(id)?.(progress),
		};
	},
} as const;
