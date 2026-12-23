import { useContext, useEffect } from "react";
import { ClientContext } from "#client/client.ts";
import { SendHistoryService } from "#client/features/editor/services/SendHistoryService.ts";
import { useSendHistoryStore } from "#client/features/editor/stores/useSendHistoryStore.ts";

/** What was sent from the editor and run from it, oldest first. */
export const useSendHistory = () => {
	const client = useContext(ClientContext);
	useEffect(() => {
		SendHistoryService.load({ client });
	}, [client]);
	return useSendHistoryStore((state) => state.entries);
};
