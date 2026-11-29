import type { Ffmpeg } from "@computah/files";

/**
 * ffmpeg as a host holds it, for converting media a model can't read. Only a
 * host with Node's APIs has one of the machine's own (the CLI, the desktop
 * app's main process, through `FfmpegHostService`); a webview reaches it
 * over its host's RPC, through `FfmpegRemoteService`. Without either, media
 * is converted in WebAssembly.
 */
export interface ClientFfmpeg {
	/** The machine's ffmpeg: what is reported, and what `install` adds. */
	native: Ffmpeg;
	/** What converts: `native` where it is available, else WebAssembly. */
	ffmpeg: Ffmpeg;
}

/** What a host carries for a remote caller: one of `native`'s methods. */
export type FfmpegRequest =
	| { method: "status"; refresh?: boolean }
	| { method: "process"; request: unknown }
	/** Install progress is sent back under `id`. */
	| { method: "install"; id: string };
