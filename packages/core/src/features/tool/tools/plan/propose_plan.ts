import { z } from "zod";
import {
	AskQuestionUtils,
	zQuestion,
} from "#core/features/tool/tools/questions/ask_question.ts";
import type {
	ToolBlock,
	ToolDisplay,
	ToolField,
} from "#core/features/tool/types/display.ts";
import type {
	Tool,
	ToolDefinition,
	ToolFactory,
} from "#core/features/tool/types/tool.ts";
import { ToolDisplayUtils } from "#core/features/tool/utils/ToolDisplayUtils.ts";

/** The buttons a proposal is answered with, the main one last. */
export const PLAN_REVIEW = {
	name: "review",
	revise: "Revise",
	accept: "Accept",
} as const;

/** Where the user's requested changes are sent, in the feedback. */
const NOTES = "notes";

export const propose_plan = {
	name: "propose_plan",
	description:
		"Propose a plan to the user and wait for their review. They either accept it, and you carry it out right away, or send it back with changes and answers to your questions, and you propose it again.",
	input: z.object({
		plan: z
			.string()
			.describe(
				"The plan in Markdown, short enough to skim: the goal, the approach and the decisions it rests on, and how the result will be checked. Leave the steps to `steps`.",
			),
		steps: z
			.array(z.string())
			.min(1)
			.describe("Concrete steps in order, each saying what it changes."),
		questions: z
			.array(zQuestion)
			.max(4)
			.optional()
			.describe(
				"Open questions for the user, rather than guessing at the answers.",
			),
	}),
	feedback: z.record(z.string(), z.string()),
	output: z.object({
		accepted: z.boolean(),
		/** What the user wants changed. */
		notes: z.string().optional(),
		answers: z.record(z.string(), z.string()).optional(),
		next: z.string(),
	}),
} as const satisfies ToolDefinition;

type Output = z.infer<typeof propose_plan.output>;

const display: ToolDisplay<typeof propose_plan> = {
	status: ({ output }) => {
		const [result] = output;
		if (result?.accepted)
			return ToolDisplayUtils.status.plan(["Accepting", "Accepted"]);
		return ToolDisplayUtils.status.plan();
	},
	input: ({ input }) => [
		...(input.plan ? [{ type: "markdown" as const, value: input.plan }] : []),
		...(input.steps?.length
			? [
					ToolDisplayUtils.todos(
						input.steps.map((content) => ({ content, status: "pending" })),
					),
				]
			: []),
	],
	fields: ({ input }) => {
		const questions = AskQuestionUtils.getQuestions(input);
		return [
			// Each question is labelled, as the plan, not it, heads the call.
			...AskQuestionUtils.getFields(questions, true).map((field, index) => ({
				...field,
				label: questions[index]?.question,
			})),
			{
				type: "choice",
				name: NOTES,
				label: questions.length ? "Anything to change?" : undefined,
				options: [],
				custom: true,
				optional: true,
				placeholder: "What to change, for Revise…",
			} satisfies ToolField,
		];
	},
	submit: {
		name: PLAN_REVIEW.name,
		labels: [PLAN_REVIEW.revise, PLAN_REVIEW.accept],
	},
	output: ({ output }) => {
		const [result] = output;
		if (!result) return [];
		return [
			...(result.accepted
				? []
				: [{ type: "text", value: "Sent back for changes" } as ToolBlock]),
			...AskQuestionUtils.answerBlocks({
				...result.answers,
				...(result.notes ? { "Changes:": result.notes } : {}),
			}),
		];
	},
};

export const createProposePlanTool: ToolFactory<
	Tool<typeof propose_plan, void>
> = (options) => ({
	...propose_plan,
	...options,
	display,
	execute: async ({ input, feedback }) => {
		const accepted = feedback?.[PLAN_REVIEW.name] === PLAN_REVIEW.accept;
		const notes = feedback?.[NOTES]?.trim();
		const answers = AskQuestionUtils.getAnswers(input, feedback);
		const value: Output = {
			accepted,
			...(notes ? { notes } : {}),
			...(Object.keys(answers).length ? { answers } : {}),
			next: accepted
				? "The user accepted the plan: carry it out now, keeping its steps current with update_plan."
				: "The user wants changes: revise the plan with their notes and answers, then propose it again.",
		};
		return [{ type: "json", value }];
	},
});
