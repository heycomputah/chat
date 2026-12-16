import { execFile } from "node:child_process";
import { processes as listProcesses } from "systeminformation";
import type { zLaunchHostProcess } from "#core/features/tool/types/launch.ts";

const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(\d+)\s?(.*)$/;

export const LaunchProcessService = {
	/**
	 * Every process on the machine as it is now, with its full command line;
	 * never cached, as a pid read earlier may have gone to another process.
	 * `ps` everywhere it is, since systeminformation reports neither groups nor
	 * whole command lines there; on Windows, its `command` is the whole line.
	 */
	list: async (): Promise<zLaunchHostProcess[]> => {
		if (process.platform === "win32") {
			const { list } = await listProcesses();
			return list.map((process) => ({
				pid: process.pid,
				ppid: process.parentPid,
				pgid: null,
				command: process.command,
			}));
		}
		const stdout = await new Promise<string>((resolve, reject) => {
			execFile(
				"ps",
				["-A", "-ww", "-o", "pid=,ppid=,pgid=,command="],
				{ timeout: 5000, maxBuffer: 16 * 1024 * 1024 },
				(error, stdout) => (error ? reject(error) : resolve(stdout)),
			);
		});
		const processes: zLaunchHostProcess[] = [];
		for (const line of stdout.split("\n")) {
			const match = line.match(PS_LINE);
			if (!match) continue;
			processes.push({
				pid: Number(match[1]),
				ppid: Number(match[2]),
				pgid: Number(match[3]),
				command: match[4] ?? "",
			});
		}
		return processes;
	},
} as const;
