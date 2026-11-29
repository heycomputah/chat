import {
	autoFfmpeg,
	type InstallProgress,
	type InstallResult,
	nativeFfmpeg,
	nodeWasmFfmpeg,
	zMediaRequest,
} from "@computah/files/node";
import type {
	ClientFfmpeg,
	FfmpegRequest,
} from "#client/features/file/types/ffmpeg.ts";

/**
 * ffmpeg for runtimes with Node's APIs: the CLI holds it itself, and the
 * desktop app's main process holds it for its webview, which reaches it
 * through {@link FfmpegHostService.serve}. Where none is on the machine,
 * media is converted in WebAssembly, its core kept on disk.
 */
export const FfmpegHostService = {
	create: (): ClientFfmpeg => {
		const native = nativeFfmpeg();
		return { native, ffmpeg: autoFfmpeg([native, nodeWasmFfmpeg()]) };
	},

	/**
	 * Answers a remote caller's requests (`FfmpegRemoteService`) with the
	 * machine's own ffmpeg; the caller falls back to WebAssembly itself. What
	 * arrives is checked before anything runs, and is only ever what to make,
	 * never ffmpeg's arguments.
	 */
	serve: ({
		ffmpeg,
		onProgress,
	}: {
		ffmpeg: ClientFfmpeg;
		onProgress: (_: { id: string; progress: InstallProgress }) => void;
	}) => {
		return async (request: FfmpegRequest): Promise<unknown> => {
			if (request.method === "status")
				return await ffmpeg.native.status({ refresh: request.refresh });
			if (request.method === "process")
				return await ffmpeg.native.process(
					zMediaRequest.parse(request.request),
				);
			if (request.method === "install") {
				const { id } = request;
				const result: InstallResult = ffmpeg.native.install
					? await ffmpeg.native.install({
							onProgress: (progress) => onProgress({ id, progress }),
						})
					: {
							ok: false,
							installed: [],
							error: "This ffmpeg cannot be installed.",
						};
				return result;
			}
			throw new Error(
				`Unknown ffmpeg method: ${(request as { method: string }).method}`,
			);
		};
	},
} as const;
