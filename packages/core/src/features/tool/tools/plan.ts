import { PlanService } from "#core/features/agent/services/PlanService.ts";
import { createProposePlanTool } from "#core/features/tool/tools/plan/propose_plan.ts";
import { createUpdatePlanTool } from "#core/features/tool/tools/plan/update_plan.ts";
import type {
	Toolset,
	ToolsetFactory,
} from "#core/features/tool/types/tool.ts";

/**
 * The plan's own tools, there for as long as the chat has one: once a message
 * asks for a plan with `/plan`, it is proposed for review and its steps are
 * kept current through the work that follows. Their instructions travel with
 * that message instead of the system prompt (see `PlanService.getContext`).
 */
export const createPlanToolset: ToolsetFactory<Toolset<void>> = async (
	options,
) => ({
	name: "plan",
	tools: [
		await createProposePlanTool(options),
		await createUpdatePlanTool(options),
	],
	...options,
	when: (context) => PlanService.isActive(context.messages),
});
