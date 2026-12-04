import { useMemo } from "react";
import type { AgentStreamEvent } from "#client/core/services/StreamService.ts";
import { useStream } from "#client/features/agent/hooks/useStream.ts";
import { useStreamStore } from "#client/features/agent/stores/useStreamStore.ts";
import { useChat } from "#client/features/chat/hooks/useChat.ts";
import { useMessaging } from "#client/features/chat/hooks/useMessaging.ts";
import { useMessages } from "#client/features/message/hooks/useMessages.ts";
import { useToolFeedbackStore } from "#client/features/part/stores/useToolFeedbackStore.ts";
import { PlanService } from "#core/features/agent/services/PlanService.ts";
import type { MessageState } from "#core/features/data/types/message.ts";
import type { zToolCallPart } from "#core/features/data/types/part.ts";
import { propose_plan } from "#core/features/tool/tools/plan/propose_plan.ts";

/**
 * The open chat's plan, as its calls leave it: the reply being generated is
 * read as it streams, so steps tick off as they are reported. While its
 * proposal waits on the user, and asks nothing, it can be accepted from here.
 */
export const useChatPlan = () => {
	const { chat } = useChat();
	const { messages } = useMessages();
	const { sendToolFeedback } = useMessaging();

	const streamKey = useStreamStore((state) =>
		chat.data ? state.chatAgentStreams.get(chat.data.id) : undefined,
	);
	const streamed = useStream<AgentStreamEvent>(streamKey ?? "")?.items.at(-1);
	const answered = useToolFeedbackStore((state) => state.answered);

	const list = useMemo(() => {
		const saved = messages.data?.messages ?? [];
		if (!streamed) return saved;
		return saved.map((message) =>
			message.id === streamKey ? { ...message, data: streamed.data } : message,
		);
	}, [messages.data, streamed, streamKey]);

	const plan = useMemo(() => PlanService.getCurrent(list), [list]);

	/** The proposal's call, and the message it is in, while it can be answered. */
	const findProposal = () => {
		if (plan?.status !== "proposed" || answered.has(plan.id)) return null;
		for (const message of list) {
			const part = message.data
				.flat()
				.find(
					(entry): entry is zToolCallPart =>
						entry.type === "toolCall" && entry.id === plan.id,
				);
			// Only Computah's own proposals are answered with a review, and
			// one asking questions is answered where they are, on the call.
			if (
				part &&
				!part.partial &&
				part.name === propose_plan.name &&
				!(part.input as { questions?: unknown[] })?.questions?.length
			)
				return { message: message as MessageState, part };
		}
		return null;
	};
	const proposal = findProposal();

	const accept = () => {
		if (!proposal) return;
		sendToolFeedback.mutate({
			seed: proposal.message,
			part: proposal.part,
			feedback: PlanService.accept,
		});
	};

	return {
		plan,
		/** Accepts the proposal, when one is waiting. */
		accept: proposal ? accept : undefined,
		accepting: sendToolFeedback.isPending,
	};
};
