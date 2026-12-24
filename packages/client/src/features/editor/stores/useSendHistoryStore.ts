import { create } from "zustand";
import type { zData } from "#core/features/data/types/part.ts";

/** Where stepping through the history is, and what was written along the way. */
export interface SendHistoryRecall {
	/** The entry shown. */
	index: number;
	/** What was being written before the first step back. */
	draft: zData;
	/** Entries as they were edited once recalled, by index. */
	edits: ReadonlyMap<number, zData>;
}

interface SendHistoryStore {
	/** What was sent from the editor, and the commands run from it, oldest first. */
	entries: zData[];
	/** Whether what was kept from earlier sessions has been read in yet. */
	isLoaded: boolean;
	/** The entry stepped back to, while there is one. */
	recall: SendHistoryRecall | null;
}

/** Written through `SendHistoryService`, which keeps it in the client's storage. */
export const useSendHistoryStore = create<SendHistoryStore>(() => ({
	entries: [],
	isLoaded: false,
	recall: null,
}));
