import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import type { zLaunch, zSettings } from "#core/features/data/types/user.ts";
import type {
	zLaunchHostProcess,
	zLaunchState,
	zLaunchStatus,
} from "#core/features/tool/types/launch.ts";

const ESC = String.fromCharCode(27);
const BEL = String.fromCharCode(7);
/** Terminal escape sequences: colors, cursor moves, titles. */
const ANSI_REGEX = new RegExp(
	`${ESC}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BEL}${ESC}]*(?:${BEL}|${ESC}\\\\)|[@-Z\\\\-_])`,
	"g",
);

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** What sets a signal target apart from the script when written on one line. */
const SIGNAL_TARGET_MARK = " # signal: ";
/** Processes listed in an error about a signal target, at most. */
const MAX_LISTED = 20;

/** A command line compared as written: without quotes, spaces collapsed. */
const flatten = (text: string) =>
	text.replace(/["']/g, "").replace(/\s+/g, " ").trim();

const listProcesses = (processes: zLaunchHostProcess[]) =>
	processes
		.slice(0, MAX_LISTED)
		.map(
			({ pid, command }) =>
				`- ${pid}: ${command.length > 200 ? `${command.slice(0, 200)}…` : command}`,
		)
		.concat(
			processes.length > MAX_LISTED
				? [`- …and ${processes.length - MAX_LISTED} more`]
				: [],
		)
		.join("\n");

export const LaunchUtils = {
	/** A project's launches: only its own, never the user's. */
	of: (project?: { settings?: zSettings | null } | null): zLaunch[] =>
		project?.settings?.launches ?? [],

	/** The launch a name means, matched exactly, then without regard to case. */
	find: ({ launches, name }: { launches: zLaunch[]; name: string }) =>
		launches.find((launch) => launch.name === name) ??
		launches.find(
			(launch) => launch.name.toLowerCase() === name.trim().toLowerCase(),
		),

	/** A status for a launch its host has never run. */
	idle: (id: string): zLaunchStatus => ({
		id,
		state: "stopped",
		pid: null,
		startedAt: null,
		endedAt: null,
		code: null,
		signal: null,
		ports: [],
		cpu: null,
		memory: null,
		processes: 0,
	}),

	isActive: (state?: zLaunchState) =>
		state === "running" || state === "stopping",

	/** A size written short: `950 B`, `12 MB`, `1.2 GB`. */
	formatBytes: (bytes: number) => {
		let value = bytes;
		let unit = 0;
		while (value >= 1024 && unit < UNITS.length - 1) {
			value /= 1024;
			unit++;
		}
		return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${UNITS[unit]}`;
	},

	formatCpu: (cpu: number) =>
		`${cpu >= 10 ? Math.round(cpu) : cpu.toFixed(1)}%`,

	/** How long the current run has gone on, or how long ago the last ended. */
	uptime: (status: zLaunchStatus, now = Date.now()) =>
		LaunchUtils.isActive(status.state) && status.startedAt !== null
			? CommonUtils.formatElapsed(Math.max(0, now - status.startedAt))
			: null,

	/** How the last run ended: `exit 1`, `SIGTERM`. */
	exit: (status: zLaunchStatus) =>
		status.signal
			? status.signal
			: status.code !== null
				? `exit ${status.code}`
				: null,

	/** The state as a word, with how a run that ended on its own ended. */
	label: (status: zLaunchStatus) => {
		if (status.state === "exited") {
			const exit = LaunchUtils.exit(status);
			return status.code === 0 && !status.signal
				? "finished"
				: `crashed${exit ? ` (${exit})` : ""}`;
		}
		return status.state;
	},

	/**
	 * What is worth showing about a run beside its name, each as a short
	 * piece: `3m 12s`, `:3000 :5173`, `2.1% CPU`, `120 MB`.
	 */
	details: (status: zLaunchStatus, now = Date.now()) => {
		if (!LaunchUtils.isActive(status.state)) {
			return status.state === "exited" ? [LaunchUtils.label(status)] : [];
		}
		return [
			LaunchUtils.uptime(status, now),
			status.ports.length
				? status.ports.map((port) => `:${port}`).join(" ")
				: null,
			status.cpu !== null ? `${LaunchUtils.formatCpu(status.cpu)} CPU` : null,
			status.memory !== null ? LaunchUtils.formatBytes(status.memory) : null,
		].filter((piece): piece is string => !!piece);
	},

	/** A status as the model reads it: no ids, times as durations. */
	describe: ({
		launch,
		status,
		now = Date.now(),
	}: {
		launch: zLaunch;
		status: zLaunchStatus;
		now?: number;
	}) => {
		const active = LaunchUtils.isActive(status.state);
		return {
			name: launch.name,
			state: LaunchUtils.label(status),
			...(active && {
				pid: status.pid,
				uptime: LaunchUtils.uptime(status, now),
				ports: status.ports,
				cpu:
					status.cpu !== null ? LaunchUtils.formatCpu(status.cpu) : undefined,
				memory:
					status.memory !== null
						? LaunchUtils.formatBytes(status.memory)
						: undefined,
				processes: status.processes,
			}),
			...(!active &&
				status.endedAt !== null && {
					ended: `${CommonUtils.formatElapsed(Math.max(0, now - status.endedAt))} ago`,
					exit: LaunchUtils.exit(status),
				}),
		};
	},

	/** Why a signal target is not a regular expression; null when it is. */
	patternError: (pattern: string) => {
		try {
			new RegExp(pattern.trim());
			return null;
		} catch (error) {
			return error instanceof Error ? error.message : String(error);
		}
	},

	/**
	 * The processes a launch is made of: its root, the rest of its process
	 * group (which keeps what its shell started once the shell is gone), and
	 * everything under either.
	 */
	members: ({
		processes,
		root,
	}: {
		processes: zLaunchHostProcess[];
		root: number;
	}) => {
		const children = new Map<number, zLaunchHostProcess[]>();
		for (const process of processes) {
			const siblings = children.get(process.ppid);
			if (siblings) siblings.push(process);
			else children.set(process.ppid, [process]);
		}
		const queue = processes.filter(
			(process) => process.pid === root || process.pgid === root,
		);
		const seen = new Set<number>();
		const members: zLaunchHostProcess[] = [];
		while (queue.length) {
			const process = queue.shift() as zLaunchHostProcess;
			if (seen.has(process.pid)) continue;
			seen.add(process.pid);
			members.push(process);
			queue.push(...(children.get(process.pid) ?? []));
		}
		return members.sort((a, b) => a.pid - b.pid);
	},

	/**
	 * The one process of a launch that its signal target means. Only the
	 * launch's own processes are considered, never the shell running its
	 * script (whose command line holds the script's words), and of a match
	 * and the matches under it only the outermost: a tool's helpers often run
	 * under the same name, as Flutter's do. Anything else is an error, so a
	 * signal never reaches a process it was not meant for.
	 *
	 * @param wrapper How the launch's shell was started, up to its script
	 * 	(`/bin/sh -c`); a process started so is that shell, not the target.
	 */
	findSignalTarget: ({
		processes,
		root,
		pattern,
		wrapper,
	}: {
		processes: zLaunchHostProcess[];
		root: number;
		pattern: string;
		wrapper: string;
	}): zLaunchHostProcess => {
		const regex = new RegExp(pattern);
		const shell = `${flatten(wrapper)} `;
		const members = LaunchUtils.members({ processes, root });
		const matches = members.filter(
			(process) =>
				!flatten(process.command).startsWith(shell) &&
				regex.test(process.command),
		);

		const matched = new Set(matches.map((process) => process.pid));
		const byPid = new Map(processes.map((process) => [process.pid, process]));
		const outermost = matches.filter((process) => {
			const seen = new Set([process.pid]);
			for (
				let parent = byPid.get(process.ppid);
				parent && !seen.has(parent.pid);
				parent = byPid.get(parent.ppid)
			) {
				if (matched.has(parent.pid)) return false;
				seen.add(parent.pid);
			}
			return true;
		});

		const [target, ...others] = outermost;
		if (!target) {
			throw new Error(
				`No process of the launch matches its signal target /${pattern}/. Its processes:\n${listProcesses(members)}`,
			);
		}
		if (others.length) {
			throw new Error(
				`The signal target /${pattern}/ matches ${outermost.length} separate processes of the launch, so nothing was sent. Make it match only one:\n${listProcesses(outermost)}`,
			);
		}
		return target;
	},

	/** Output without its colors and cursor movement, as text to read. */
	stripAnsi: (text: string) =>
		text.replace(ANSI_REGEX, "").replace(/\r(?!\n)/g, "\n"),

	/** The last `lines` lines of some output. */
	tail: (text: string, lines: number) => {
		const all = text.replace(/\n$/, "").split("\n");
		return all.slice(Math.max(0, all.length - lines)).join("\n");
	},

	/**
	 * A launch written on one line, as the terminal UI edits it: `name: script`,
	 * then ` # signal: pattern` with a signal target (a shell comment, so the
	 * script means the same either way). A line without a name is named by its
	 * script.
	 */
	format: (launch: Pick<zLaunch, "name" | "script" | "signalTarget">) =>
		(launch.name === launch.script
			? launch.script
			: `${launch.name}: ${launch.script}`) +
		(launch.signalTarget ? `${SIGNAL_TARGET_MARK}${launch.signalTarget}` : ""),

	/**
	 * The reverse of `format`: the name is what comes before the first `: `,
	 * the signal target what comes after the last ` # signal: `.
	 */
	parse: (
		text: string,
	): Pick<zLaunch, "name" | "script" | "signalTarget"> | null => {
		let trimmed = text.trim();
		if (!trimmed) return null;
		let signalTarget = "";
		const mark = trimmed.lastIndexOf(SIGNAL_TARGET_MARK);
		if (mark > 0) {
			signalTarget = trimmed.slice(mark + SIGNAL_TARGET_MARK.length).trim();
			trimmed = trimmed.slice(0, mark).trim();
		}
		const index = trimmed.indexOf(": ");
		if (index <= 0) return { name: trimmed, script: trimmed, signalTarget };
		const name = trimmed.slice(0, index).trim();
		const script = trimmed.slice(index + 2).trim();
		return script ? { name, script, signalTarget } : null;
	},
} as const;
