import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

export const ProcessUtils = {
	/** Whether `program` is on the `PATH`. */
	which: (program: string) =>
		(process.env.PATH ?? "")
			.split(delimiter)
			.some((dir) => dir && existsSync(join(dir, program))),

	/**
	 * Runs `command` to completion, answering what it printed, or `null` where
	 * it could not start, failed, or took longer than `timeout` ms. Its stderr is
	 * dropped, as anything it wrote there would land on the screen.
	 */
	output: ([program, ...args]: string[], { timeout = 2000 } = {}) =>
		new Promise<Buffer | null>((resolve) => {
			if (!program) return resolve(null);
			const child = spawn(program, args, {
				stdio: ["ignore", "pipe", "ignore"],
			});
			const chunks: Buffer[] = [];
			const timer = setTimeout(() => child.kill(), timeout);
			child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
			child.once("error", () => {
				clearTimeout(timer);
				resolve(null);
			});
			child.once("close", (code) => {
				clearTimeout(timer);
				resolve(code === 0 ? Buffer.concat(chunks) : null);
			});
		}),

	/**
	 * Hands `input` to `command` on its stdin, answering whether it took it.
	 * Settles once it exits rather than once its output closes: clipboard tools
	 * fork into the background to keep serving what they were given, and that
	 * fork outlives the call. It runs in its own session, so it is not taken
	 * down with the terminal the app quits in.
	 */
	input: (
		[program, ...args]: string[],
		input: Uint8Array | string,
		{ timeout = 2000 } = {},
	) =>
		new Promise<boolean>((resolve) => {
			if (!program) return resolve(false);
			const child = spawn(program, args, {
				stdio: ["pipe", "ignore", "ignore"],
				detached: true,
			});
			const timer = setTimeout(() => child.kill(), timeout);
			child.once("error", () => {
				clearTimeout(timer);
				resolve(false);
			});
			child.once("exit", (code) => {
				clearTimeout(timer);
				resolve(code === 0);
			});
			child.stdin.on("error", () => {});
			child.stdin.end(input);
			child.unref();
		}),
} as const;
