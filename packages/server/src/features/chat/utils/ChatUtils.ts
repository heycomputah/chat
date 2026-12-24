import type { ChatState } from "#core/features/data/types/chat.ts";
import { ChatUtils as CoreChatUtils } from "#core/features/data/utils/ChatUtils.ts";

type Time = ChatState["createdAt"];

/**
 * When a chat's messages were last added and written, null without any. Worked
 * out by the database, as a chat can have thousands of them.
 */
type LatestMessages = { createdAt: Time | null; updatedAt: Time | null };

export const ChatUtils = {
	toLatestMessages: ({
		createdAt,
		updatedAt,
	}: LatestMessages): ChatState["messages"] =>
		createdAt
			? [
					{
						createdAt,
						// The last one added may not have been written to since.
						updatedAt:
							updatedAt &&
							Temporal.PlainDateTime.compare(updatedAt, createdAt) > 0
								? updatedAt
								: null,
					},
				]
			: [],

	toChatState: ({
		messages,
		...chat
	}: Omit<ChatState, "unread" | "messages"> & {
		messages: LatestMessages;
	}): ChatState => {
		const state = { ...chat, messages: ChatUtils.toLatestMessages(messages) };
		return {
			...state,
			unread:
				CoreChatUtils.getActivity(state) >
				chat.readAt.toZonedDateTime("UTC").epochMilliseconds,
		};
	},
} as const;
