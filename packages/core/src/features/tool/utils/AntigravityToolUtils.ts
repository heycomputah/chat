import type { ToolBlock } from "#core/features/tool/types/display.ts";
import {
	type AgentToolDisplay,
	type AgentToolInput,
	AgentToolUtils,
} from "#core/features/tool/utils/AgentToolUtils.ts";
import { ToolDisplayUtils } from "#core/features/tool/utils/ToolDisplayUtils.ts";

const { make, str } = AgentToolUtils;

/**
 * What its tools are declared under: several share a name with Computah's
 * (`write_file`, `search_web`), which can be offered beside them.
 */
const PREFIX = "antigravity_";

const list = (value: unknown): AgentToolInput[] =>
	Array.isArray(value) ? value : [];

const onPath = (verb: [string, string]) => (input: AgentToolInput) =>
	ToolDisplayUtils.status.paths({ verb, paths: [str(input.Path)] });

const subagents = (verb: [string, string]) =>
	make({ status: () => [verb, { count: ["subagent", "subagents"] }] });

/** The steps of its task, as a to-do list. */
const getSteps = (input: AgentToolInput) =>
	list(input.steps).map((step) => ({
		content: str(step?.title),
		status: step?.status === "done" ? "completed" : str(step?.status),
	}));

/**
 * How Antigravity's own tools are shown, in the look of their Computah
 * counterparts. `AntigravityProvider` turns their results into the parts
 * those tools return; the text left beside them is a notice.
 */
const displays: Record<string, AgentToolDisplay> = {
	run_command: {
		...AgentToolUtils.command((input) => str(input.CommandLine)),
		output: ({ output }) =>
			output.flatMap((result) =>
				ToolDisplayUtils.commandOutput(result as AgentToolInput),
			),
		text: "notice",
	},
	read_file: make({
		status: onPath(["Reading", "Read"]),
		output: ({ input, output }) =>
			output.map((read) =>
				ToolDisplayUtils.text({
					path: str(input.Path),
					content: str((read as AgentToolInput)?.content),
				}),
			),
		text: "notice",
	}),
	write_file: make({
		tracksChanges: true,
		status: onPath(["Writing", "Wrote"]),
		input: (input): ToolBlock[] => [
			// An artifact, such as a plan, is written for the user to read.
			input.ArtifactMetadata
				? { type: "markdown", value: str(input.Content) }
				: ToolDisplayUtils.text({
						path: str(input.Path),
						content: str(input.Content),
					}),
		],
	}),
	edit_file: make({
		tracksChanges: true,
		status: onPath(["Editing", "Edited"]),
		input: (input) => [
			ToolDisplayUtils.diff({
				path: str(input.Path),
				before: str(input.Target),
				after: str(input.Replacement),
			}),
		],
	}),
	search_web: make({
		status: (input) => ToolDisplayUtils.status.searchWeb(str(input.query)),
	}),
	manage_task: make({
		status: () => [["Managing", "Managed"], { count: ["command", "commands"] }],
	}),
	// Answered by the user's next message: Antigravity ends its turn to ask.
	ask_question: make({
		status: (input) => {
			const questions = list(input.questions);
			return [
				["Asking", "Asked"],
				{
					count: ["question", "questions"],
					subject:
						questions.length === 1
							? str(questions[0]?.question)
							: `${questions.length} questions`,
				},
			];
		},
		input: (input) =>
			list(input.questions).map((question) => ({
				type: "markdown",
				value: [
					str(question?.question),
					list(question?.options)
						.map((option) => `- ${str(option)}`)
						.join("\n"),
				].join("\n\n"),
			})),
		text: "notice",
	}),
	invoke_subagent: AgentToolUtils.subagent({
		task: (input) => str(input.Role),
		prompt: (input) => str(input.Prompt),
	}),
	define_subagent: subagents(["Defining", "Defined"]),
	manage_subagents: subagents(["Managing", "Managed"]),
	send_message: subagents(["Messaging", "Messaged"]),
	update_steps: AgentToolUtils.todos(getSteps),
};

export const AntigravityToolUtils = {
	PREFIX,

	getSteps,

	/** How one of Antigravity's own tools is shown, if it is one. */
	getDisplay: (name: string): AgentToolDisplay | undefined => {
		if (!name.startsWith(PREFIX)) return undefined;
		const own = name.slice(PREFIX.length);
		return Object.hasOwn(displays, own) ? displays[own] : undefined;
	},
} as const;
