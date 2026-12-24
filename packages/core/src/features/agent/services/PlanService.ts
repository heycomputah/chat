import type { zAgentMessage } from "#core/features/agent/types/agent.ts";
import type {
	zData,
	zToolCallPart,
	zToolResultPart,
} from "#core/features/data/types/part.ts";
import {
	PLAN_REVIEW,
	propose_plan,
} from "#core/features/tool/tools/plan/propose_plan.ts";
import {
	update_plan,
	type zPlanStepStatus,
} from "#core/features/tool/tools/plan/update_plan.ts";
import { AntigravityToolUtils } from "#core/features/tool/utils/AntigravityToolUtils.ts";
import { ToolUtils } from "#core/features/tool/utils/ToolUtils.ts";

/** The command a message asks for a plan with. */
const COMMAND = "plan";

/**
 * Calls that propose a plan, by tool name, with the plan's Markdown and steps:
 * Computah's own, Claude Code's `ExitPlanMode` and Cursor's `createPlan`.
 */
const PROPOSALS: Record<
	string,
	(input: Record<string, unknown>) => { plan: string; steps?: unknown }
> = {
	[propose_plan.name]: (input) => ({
		plan: String(input.plan ?? ""),
		steps: input.steps,
	}),
	ExitPlanMode: (input) => ({ plan: String(input.plan ?? "") }),
	createPlan: (input) => ({ plan: String(input.plan ?? "") }),
};

/** Calls that report the plan's steps, by tool name, with the steps. */
const UPDATES: Record<string, (input: Record<string, unknown>) => unknown> = {
	[update_plan.name]: (input) => input.steps,
	TodoWrite: (input) => input.todos,
	updateTodos: (input) => input.todos,
	[`${AntigravityToolUtils.PREFIX}update_steps`]: AntigravityToolUtils.getSteps,
};

export interface PlanStep {
	content: string;
	status: zPlanStepStatus;
}

export interface Plan {
	/** The call that proposed it, or that first listed the steps. */
	id: string;
	/** The plan's Markdown, absent for a to-do list proposed by nothing. */
	plan?: string;
	steps: PlanStep[];
	/**
	 * `proposed` while it waits on the user's review, `revising` once sent
	 * back, and `accepted` once the work can start.
	 */
	status: "proposed" | "revising" | "accepted";
}

/** A step as any of the tools spell it, in Computah's words. */
const toStep = (value: unknown): PlanStep | null => {
	if (typeof value === "string") return { content: value, status: "pending" };
	if (!value || typeof value !== "object") return null;
	const entry = value as Record<string, unknown>;
	const content = String(entry.step ?? entry.content ?? "");
	if (!content) return null;
	const status = String(entry.status ?? "").toLowerCase();
	return {
		content,
		status: status.includes("complet")
			? "completed"
			: status.includes("cancel")
				? "cancelled"
				: status.includes("progress")
					? "in_progress"
					: "pending",
	};
};

const toSteps = (value: unknown): PlanStep[] =>
	Array.isArray(value)
		? value.flatMap((entry) => {
				const step = toStep(entry);
				return step ? [step] : [];
			})
		: [];

/** Whether a proposal's result means the user accepted it. */
const isAccepted = (call: zToolCallPart, result?: zToolResultPart) => {
	if (call.name === propose_plan.name)
		return !!ToolUtils.json<typeof propose_plan>(result)[0]?.accepted;
	// Another agent's proposal stands as accepted once it ran without error.
	return !!result && !result.error;
};

/**
 * A plan asked for with `/plan`. It is not stored anywhere of its own: the
 * latest call proposing one, and the latest reporting its steps, are the plan,
 * so it is kept, branched and edited with the messages it is in.
 */
export const PlanService = {
	command: COMMAND,

	/** Whether the user asked for a plan anywhere in the chat. */
	isActive: (messages: Pick<zAgentMessage, "author" | "data">[]) =>
		messages.some(
			(message) =>
				message.author === "USER" &&
				message.data
					.flat()
					.some((part) => part.type === "command" && part.name === COMMAND),
		),

	/** The chat's plan as its calls leave it, or null when there is none. */
	getCurrent: (messages: { data: zData }[]): Plan | null => {
		const parts = messages.flatMap((message) => message.data.flat());
		const results = new Map(
			parts.flatMap((part) =>
				part.type === "toolResult" ? [[part.id, part]] : [],
			),
		);

		let plan = null as Plan | null;
		for (const part of parts) {
			if (part.type !== "toolCall") continue;
			const input = (part.input ?? {}) as Record<string, unknown>;
			const propose = PROPOSALS[part.name];
			if (propose) {
				const proposal = propose(input);
				const result = results.get(part.id);
				plan = {
					id: part.id,
					plan: proposal.plan,
					// A proposal without steps keeps those already listed.
					steps: toSteps(proposal.steps).length
						? toSteps(proposal.steps)
						: (plan?.steps ?? []),
					status: !result
						? "proposed"
						: isAccepted(part, result)
							? "accepted"
							: "revising",
				};
				continue;
			}
			const update = UPDATES[part.name];
			if (update) {
				const steps = toSteps(update(input));
				if (!steps.length) continue;
				plan = plan
					? { ...plan, steps }
					: { id: part.id, steps, status: "accepted" };
			}
		}
		return plan;
	},

	/** Whether a call proposes the plan or reports on it. */
	isPlanCall: (name: string) => name in PROPOSALS || name in UPDATES,

	/** The feedback a proposal is accepted with. */
	accept: { [PLAN_REVIEW.name]: PLAN_REVIEW.accept },

	/** What the message that asked for the plan tells the model, in its context. */
	getContext: () =>
		`<plan>
The user wants a plan before the work is done. Look into whatever you need first without changing anything, then propose it with \`${propose_plan.name}\`: the goal, the approach and the decisions it rests on, and how the result will be checked in \`plan\`; concrete steps, each saying what it changes, in \`steps\`; and any open questions in \`questions\` rather than guessing at the answers. The call waits for the user's review. Once they accept it, carry it out right away, keeping its steps current with \`${update_plan.name}\`; if they send it back, propose it again with their changes.
</plan>`,
} as const;
