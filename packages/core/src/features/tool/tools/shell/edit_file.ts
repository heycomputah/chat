import type { Capabilities } from "#core/core/types/capability.ts";
import { FileOperationService } from "#core/features/file/services/FileOperationService.ts";
import type { ToolDisplay } from "#core/features/tool/types/display.ts";
import { zFileEdit, zFileEditResult } from "#core/features/tool/types/files.ts";
import type {
	Tool,
	ToolDefinition,
	ToolFactory,
} from "#core/features/tool/types/tool.ts";
import { FileToolUtils } from "#core/features/tool/utils/FileToolUtils.ts";
import { ShellUtils } from "#core/features/tool/utils/ShellUtils.ts";
import { ToolDisplayUtils } from "#core/features/tool/utils/ToolDisplayUtils.ts";

export const edit_file = {
	name: "edit_file",
	description:
		"Replace a snippet of a file. For several changes, make several calls in one turn: they run in order. The result shows the edited lines in context, so there is no need to re-read the file.",
	input: zFileEdit,
	output: zFileEditResult,
} as const satisfies ToolDefinition;

const display: ToolDisplay<typeof edit_file> = {
	status: ({ input }) =>
		ToolDisplayUtils.status.paths({
			verb: ["Editing", "Edited"],
			paths: [input.path],
		}),
	input: ({ input }) => [
		ToolDisplayUtils.diff({
			path: input.path,
			before: input.old_string,
			after: input.new_string,
		}),
	],
};

export const createEditFileTool: ToolFactory<
	Tool<typeof edit_file, Pick<Capabilities, "shell" | "chatShell">>
> = (options) => ({
	...edit_file,
	...options,
	display,
	// Each call reads the file and writes it back, so two at once lose one.
	sequential: true,
	// Not checked against the file before it runs: calls in one turn are all
	// validated before any of them runs, so an edit to what an earlier call
	// in the turn wrote or edited would fail here. It fails when it runs.
	validate: async ({ input, context }) => {
		ShellUtils.detect(input.path, options.capabilities);
		return FileToolUtils.approval({
			path: input.path,
			context,
			shell: options.capabilities.shell,
		});
	},
	execute: async ({ input }) => {
		const edited = await FileOperationService.editFile({
			shell: ShellUtils.detect(input.path, options.capabilities),
			...input,
		});
		return [
			{
				type: "json",
				value: {
					path: edited.path,
					replacements: edited.replacements,
					...(edited.preview ? { preview: edited.preview } : {}),
				},
			},
		];
	},
});
