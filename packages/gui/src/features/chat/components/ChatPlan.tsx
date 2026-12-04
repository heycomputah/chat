import {
	Button,
	Collapse,
	Group,
	Paper,
	ScrollArea,
	Stack,
	Text,
	UnstyledButton,
} from "@mantine/core";
import {
	CaretDownIcon,
	CheckCircleIcon,
	CircleIcon,
	CircleNotchIcon,
	ListChecksIcon,
	XCircleIcon,
} from "@phosphor-icons/react";
import { useState } from "react";
import { useChatPlan } from "#client/features/chat/hooks/useChatPlan.ts";
import type { PlanStep } from "#core/features/agent/services/PlanService.ts";

const STEP_ICONS = {
	completed: <CheckCircleIcon size={16} weight="fill" />,
	in_progress: <CircleNotchIcon size={16} />,
	cancelled: <XCircleIcon size={16} />,
	pending: <CircleIcon size={16} />,
} as const;

function Step({ step }: { step: PlanStep }) {
	const muted = step.status === "completed" || step.status === "cancelled";
	return (
		<Group gap="xs" wrap="nowrap" align="flex-start">
			<Text
				component="span"
				c={step.status === "in_progress" ? undefined : "dimmed"}
				lh={0}
				pt={2}
			>
				{STEP_ICONS[step.status]}
			</Text>
			<Text
				size="sm"
				c={muted ? "dimmed" : undefined}
				fw={step.status === "in_progress" ? 500 : undefined}
				td={step.status === "cancelled" ? "line-through" : undefined}
			>
				{step.content}
			</Text>
		</Group>
	);
}

/**
 * The chat's plan, pinned above the composer: where its steps stand, and,
 * while its proposal waits on the user, a way to accept it. Sending it back
 * with changes and answers happens on the proposal itself.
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
			? "Waiting for your review"
			: plan.status === "revising"
				? "Being revised"
				: (current?.content ?? "Done");

	return (
		<Paper
			className="glass"
			withBorder
			radius="lg"
			mb={8}
			px="md"
			py={6}
			style={{ pointerEvents: "auto" }}
		>
			<Group justify="space-between" wrap="nowrap" gap="xs">
				<UnstyledButton
					onClick={() => setOpened((value) => !value)}
					style={{ flex: 1, minWidth: 0 }}
					aria-expanded={opened}
				>
					<Group gap="xs" wrap="nowrap">
						<ListChecksIcon size={16} />
						<Text size="sm" fw={500}>
							Plan
						</Text>
						<Text size="sm" c="dimmed">
							{done.length}/{plan.steps.length}
						</Text>
						<Text size="sm" c="dimmed" truncate style={{ flex: 1 }}>
							{summary}
						</Text>
						<CaretDownIcon
							size={14}
							style={{
								transform: opened ? "rotate(180deg)" : undefined,
								transition: "transform 150ms",
							}}
						/>
					</Group>
				</UnstyledButton>
				{accept && (
					<Button size="compact-xs" onClick={accept} loading={accepting}>
						Accept
					</Button>
				)}
			</Group>
			<Collapse expanded={opened}>
				<ScrollArea.Autosize mah="40vh" pt="xs">
					<Stack gap={6}>
						{plan.steps.map((step, index) => (
							// Steps may repeat their wording, so their place keys them.
							// biome-ignore lint/suspicious/noArrayIndexKey: see above
							<Step key={index} step={step} />
						))}
					</Stack>
				</ScrollArea.Autosize>
			</Collapse>
		</Paper>
	);
}
