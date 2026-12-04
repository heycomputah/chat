import { z } from "zod";
import type { ToolDisplay } from "#core/features/tool/types/display.ts";
import type {
	Tool,
	ToolDefinition,
	ToolFactory,
} from "#core/features/tool/types/tool.ts";
import { ToolDisplayUtils } from "#core/features/tool/utils/ToolDisplayUtils.ts";

export const zPlanStepStatus = z.enum([
	"pending",
	"in_progress",
	"completed",
	"cancelled",
]);
export type zPlanStepStatus = z.infer<typeof zPlanStepStatus>;

export const update_plan = {
	name: "update_plan",
	description:
		"Report progress on the plan: every step, in order, with where it stands. Mark a step in_progress as you start it and completed as soon as it is done; add or cancel steps as the work changes.",
	input: z.object({
		steps: z
			.array(
				z.object({
					step: z.string().describe("The step, worded as in the plan."),
					status: zPlanStepStatus,
				}),
			)
			.min(1),
	}),
	output: z.string(),
} as const satisfies ToolDefinition;

const display: ToolDisplay<typeof update_plan> = {
	status: ToolDisplayUtils.status.todos,
	input: ({ input }) => [
		ToolDisplayUtils.todos(
			(input.steps ?? []).map((step) => ({
				content: step?.step,
				status: step?.status,
			})),
		),
	],
};

export const createUpdatePlanTool: ToolFactory<
	Tool<typeof update_plan, void>
> = (options) => ({
	...update_plan,
	...options,
	display,
	execute: async () => [{ type: "json", value: "Updated." }],
});
