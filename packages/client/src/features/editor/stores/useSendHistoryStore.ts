import { create } from "zustand";
import type { zData } from "#core/features/data/types/part.ts";

interface SendHistoryStore {
	/** What was sent from the editor, and the commands run from it, oldest first. */
	entries: zData[];
	/** Whether what was kept from earlier sessions has been read in yet. */
	isLoaded: boolean;
}

/** Written through `SendHistoryService`, which keeps it in the client's storage. */
export const useSendHistoryStore = create<SendHistoryStore>(() => ({
	entries: [],
	isLoaded: false,
}));
