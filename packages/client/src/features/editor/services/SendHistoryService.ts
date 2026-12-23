import type { Client } from "#client/client.ts";
import { useSendHistoryStore } from "#client/features/editor/stores/useSendHistoryStore.ts";
import { ShellCommandUtils } from "#client/features/shell/utils/ShellCommandUtils.ts";
import { zData } from "#core/features/data/types/part.ts";
import { DataUtils } from "#core/features/data/utils/DataUtils.ts";

const STORAGE_KEY = "sendHistory";

/** Entries kept at most. */
const MAX_ENTRIES = 100;

/**
 * Of those, as many of the newest as fit in this much of the client's storage:
 * an attachment carries what it read, which can be a whole file or a
 * screenshot.
 */
const MAX_STORED_LENGTH = 256_000;

/** An entry as what it says, without the ids its parts were given. */
const getSignature = (data: zData) =>
	JSON.stringify(data.flat().map(({ id: _, ...part }) => part));

/**
 * What was sent from the editor and the commands run from it, to be stepped
 * back through and sent again — kept for later sessions in the client's
 * storage.
 */
export const SendHistoryService = {
	/** Reads in what was kept from earlier sessions, once. */
	load: ({ client }: { client: Client }) => {
		if (useSendHistoryStore.getState().isLoaded) return;
		const stored = zData
			.array()
			.safeParse(client.getStorage<unknown>(STORAGE_KEY));
		useSendHistoryStore.setState({
			entries: stored.success ? stored.data.slice(-MAX_ENTRIES) : [],
			isLoaded: true,
		});
	},

	/** Keeps what was just sent as the newest entry, unless it already is. */
	push: ({ client, data }: { client: Client; data: zData }) => {
		SendHistoryService.load({ client });
		const { entries } = useSendHistoryStore.getState();

		const last = entries.at(-1);
		if (!data.flat().length) return;
		if (last && getSignature(last) === getSignature(data)) return;

		const next = [...entries, data].slice(-MAX_ENTRIES);
		useSendHistoryStore.setState({ entries: next });

		// The newest that fit, an entry too big to keep at all left out.
		const stored: zData[] = [];
		let length = 0;
		for (const entry of next.toReversed()) {
			const size = JSON.stringify(entry).length;
			if (length + size > MAX_STORED_LENGTH) continue;
			length += size;
			stored.unshift(entry);
		}
		client.setStorage(STORAGE_KEY, stored);
	},

	/** Whether an entry is a command run with `!`, rather than a message. */
	isCommand: (data: zData) =>
		ShellCommandUtils.parse(DataUtils.getText({ data, join: "" })) !== null,
} as const;
