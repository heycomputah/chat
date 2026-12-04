import { z } from "zod";

const zPath = z.string().describe("Absolute path of the file.");

export const zFileWrite = z.object({
	path: zPath,
	content: z.string().describe("The file's whole new content."),
});
export type zFileWrite = z.infer<typeof zFileWrite>;

export const zFileEdit = z.object({
	path: zPath,
	old_string: z
		.string()
		.describe(
			"Text to replace, copied from the file with enough surrounding lines to appear exactly once.",
		),
	new_string: z
		.string()
		.describe(
			"Text to put in its place. Use an empty string to delete old_string.",
		),
	replace_all: z
		.boolean()
		.optional()
		.describe(
			"Replace every occurrence instead of failing when old_string is not unique.",
		),
});
export type zFileEdit = z.infer<typeof zFileEdit>;

export const zFileEditResult = z.object({
	path: z.string(),
	replacements: z.number(),
	/** Where the edit landed, numbered, so it can be checked without a re-read. */
	preview: z.string().optional(),
});
