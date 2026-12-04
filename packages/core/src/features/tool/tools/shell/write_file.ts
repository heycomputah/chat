import { z } from "zod";
import type { Capabilities } from "#core/core/types/capability.ts";
import type { ToolDisplay } from "#core/features/tool/types/display.ts";
import { zFileWrite } from "#core/features/tool/types/files.ts";
import type {
	Tool,
	ToolDefinition,
	ToolFactory,
} from "#core/features/tool/types/tool.ts";
import { FileToolUtils } from "#core/features/tool/utils/FileToolUtils.ts";
import { ShellUtils } from "#core/features/tool/utils/ShellUtils.ts";
import { ToolDisplayUtils } from "#core/features/tool/utils/ToolDisplayUtils.ts";

export const write_file = {
	name: "write_file",
	description:
		"Create a file, or replace all of it. Prefer edit_file to change part of a file that exists.",
	input: zFileWrite,
	output: z.object({ path: z.string() }),
} as const satisfies ToolDefinition;

const display: ToolDisplay<typeof write_file> = {
	status: ({ input }) =>
		ToolDisplayUtils.status.paths({
			verb: ["Writing", "Wrote"],
			paths: [input.path],
		}),
	input: ({ input }) => [
		ToolDisplayUtils.text({ path: input.path, content: input.content }),
	],
};

export const createWriteFileTool: ToolFactory<
	Tool<typeof write_file, Pick<Capabilities, "shell" | "chatShell">>
> = (options) => ({
	...write_file,
	...options,
	display,
	// Edits read a file and write it back, so a write between them is lost.
	sequential: true,
	validate: async ({ input, context }) => {
		ShellUtils.detect(input.path, options.capabilities);
		return FileToolUtils.approval({
			path: input.path,
			context,
			shell: options.capabilities.shell,
		});
	},
	execute: async ({ input }) => {
		const written = await ShellUtils.detect(
			input.path,
			options.capabilities,
		).writeFile({ path: input.path, content: input.content });
		return [{ type: "json", value: { path: written.path } }];
	},
});
