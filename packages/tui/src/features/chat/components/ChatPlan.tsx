import { Box, Text } from "better-ink-ui";
import { useState } from "react";
import { useChatPlan } from "#client/features/chat/hooks/useChatPlan.ts";
import type { PlanStep } from "#core/features/agent/services/PlanService.ts";
import Button from "#tui/core/components/Button.tsx";

const MARKS: Record<PlanStep["status"], string> = {
	completed: "[x]",
	in_progress: "[~]",
	cancelled: "[-]",
	pending: "[ ]",
};

/**
 * The chat's plan above the editor: one line with where its steps stand, the
 * steps themselves when opened, and, while its proposal waits on the user, a
 * way to accept it. Sending it back with changes happens on the proposal.
 */
export default function ChatPlan() {
	const { plan, accept, accepting } = useChatPlan();
	const [opened, setOpened] = useState(false);
	if (!plan?.steps.length) return null;

	const done = plan.steps.filter((step) => step.status === "completed");
	const current =
		plan.steps.find((step) => step.status === "in_progress") ??
		plan.steps.find((step) => step.status === "pending");
	const summary =
		plan.status === "proposed"
			? "waiting for your review"
			: plan.status === "revising"
				? "being revised"
				: (current?.content ?? "done");

	return (
		<Box flexDirection="column" paddingX={2} paddingBottom={1}>
			<Box gap={1}>
				<Button
					label={`${opened ? "▾" : "▸"} plan ${done.length}/${plan.steps.length}`}
					onClick={() => setOpened((value) => !value)}
				/>
				<Box flexShrink={1}>
					<Text color="textSubtle" wrap="truncate-end">
						{summary}
					</Text>
				</Box>
				{accept && (
					<Button label="accept" onClick={accept} disabled={accepting} />
				)}
			</Box>
			{opened &&
				plan.steps.map((step, index) => (
					<Text
						// Steps may repeat their wording, so their place keys them.
						// biome-ignore lint/suspicious/noArrayIndexKey: see above
						key={index}
						color={
							step.status === "completed" || step.status === "cancelled"
								? "textSubtle"
								: undefined
						}
						bold={step.status === "in_progress"}
						strikethrough={step.status === "cancelled"}
					>
						{MARKS[step.status]} {step.content}
					</Text>
				))}
		</Box>
	);
}
