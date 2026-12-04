import { z } from "zod";
import type { GitHubCapability } from "#core/core/types/capability.ts";
import { ToolOutputUtils } from "#core/features/tool/utils/ToolOutputUtils.ts";

export const zGitHubUser = z
	.object({
		login: z.string(),
		html_url: z.string(),
	})
	.nullable();

export const zGitHubLabel = z.object({
	name: z.string(),
	color: z.string().optional(),
});

const segment = (value: string | number) => encodeURIComponent(String(value));

export const GitHubToolUtils = {
	repositoryPath: ({
		owner,
		repository,
		suffix = "",
	}: {
		owner: string;
		repository: string;
		suffix?: string;
	}) => `/repos/${segment(owner)}/${segment(repository)}${suffix}`,

	segment,

	request: async <T>({
		github,
		path,
		query,
		schema,
	}: {
		github: GitHubCapability;
		path: string;
		query?: Record<string, string | number | boolean | undefined>;
		schema: z.ZodType<T>;
	}) => schema.parse(await github.request({ path, query })),

	page: (value?: number) => Math.max(1, Math.floor(value ?? 1)),

	limit: (value: number | undefined, fallback: number, maximum = 100) =>
		Math.min(maximum, Math.max(1, Math.floor(value ?? fallback))),

	clip: (value: string | null | undefined, maximum = 20_000) => {
		if (value == null || value.length <= maximum) return value ?? null;
		return `${value.slice(0, maximum)}\n… [${value.length - maximum} more characters]`;
	},

	/**
	 * Changed files with their patches sharing one budget, so a page of large
	 * diffs stays readable: small patches stay whole and only the largest are
	 * cut, each pointing at where the rest can be read.
	 */
	clipPatches: <T extends { patch?: string }>(
		files: T[],
		budget = 48_000,
	): T[] => {
		const cap = Math.min(
			12_000,
			Math.max(
				1_000,
				ToolOutputUtils.getCap(
					files.map((file) => file.patch?.length ?? 0),
					budget,
				),
			),
		);
		return files.map((file) =>
			file.patch && file.patch.length > cap
				? {
						...file,
						patch: `${file.patch.slice(0, cap)}\n… [${file.patch.length - cap} more characters of this patch; read the file with github_view_file, or ask for fewer files per page]`,
					}
				: file,
		);
	},
} as const;
