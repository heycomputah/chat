import { create } from "zustand";
import { LogUtils } from "#client/core/utils/LogUtils.ts";
import type { LogLevel, LogWriter } from "#core/logger.ts";

/** The most recent lines kept, as the console lives in memory for the session. */
const MAX_LOGS = 1000;

/** The most kept of all lines together, in characters. */
const MAX_SIZE = 8_000_000;

export interface ConsoleLog {
	id: number;
	time: string;
	level: LogLevel;
	/** Copies of what was logged, cut short where it was large. */
	data: unknown[];
	/** Roughly how much `data` holds, in characters. */
	size: number;
}

let nextId = 0;

/**
 * Appends a line, dropping the oldest once there are more than `max` or they
 * hold too much together. What was logged is copied rather than referenced, or
 * a line would keep whole messages and their attachments in memory.
 */
export const appendLog = (
	logs: ConsoleLog[],
	log: Omit<ConsoleLog, "id" | "size">,
	max = MAX_LOGS,
) => {
	const { data, size } = LogUtils.compact(log.data);
	let total = size;
	let start = logs.length;
	while (
		start > 0 &&
		logs.length - start + 1 < max &&
		total + logs[start - 1].size <= MAX_SIZE
	)
		total += logs[--start].size;
	return [...logs.slice(start), { ...log, id: nextId++, data, size }];
};

interface ConsoleStore {
	logs: ConsoleLog[];
	writer: LogWriter;
	clearLogs: () => void;
}

/**
 * Everything logged, for the console menu. Only an open menu subscribes, so a
 * log costs no render while it is closed.
 */
export const useConsoleStore = create<ConsoleStore>((set) => ({
	logs: [],
	writer: (time, level, ...data) =>
		set((state) => ({ logs: appendLog(state.logs, { time, level, data }) })),
	clearLogs: () => set({ logs: [] }),
}));
