import { z } from "zod";
import type { GitHubCapability } from "#core/core/types/capability.ts";
import { zGitHubFileDiff } from "#core/features/tool/tools/github/schemas.ts";
import type { ToolDisplay } from "#core/features/tool/types/display.ts";
import type {
	Tool,
	ToolDefinition,
	ToolFactory,
} from "#core/features/tool/types/tool.ts";
import { GitHubSourceUtils } from "#core/features/tool/utils/GitHubSourceUtils.ts";
import { GitHubToolUtils } from "#core/features/tool/utils/GitHubToolUtils.ts";

const zComparedCommit = z.object({
	sha: z.string(),
	html_url: z.string(),
	commit: z.object({
		message: z.string(),
		author: z.object({ name: z.string(), date: z.string() }),
	}),
});

const zComparison = z.object({
	status: z.string(),
	ahead_by: z.number(),
	behind_by: z.number(),
	total_commits: z.number(),
	html_url: z.string(),
	base_commit: z.object({ sha: z.string() }),
	merge_base_commit: z.object({ sha: z.string() }),
	commits: z.array(zComparedCommit),
	files: z.array(zGitHubFileDiff).optional().default([]),
});

export const github_compare = {
	name: "github_compare",
	description:
		"Compare two GitHub branches, tags, or commit SHAs and view the commits and changed-file patches between them. Long commit messages are shortened; use github_view_commit for one in full.",
	input: z.object({
		owner: z.string(),
		repository: z.string(),
		base: z.string().describe("Base branch, tag, or commit SHA."),
		head: z
			.string()
			.describe(
				"Head branch, tag, or commit SHA. A fork branch may use owner:branch.",
			),
		page: z.number().optional(),
		max_commits: z
			.number()
			.optional()
			.describe("Commits to return (default 30, at most 50)."),
	}),
	output: z.object({
		status: z.string(),
		ahead_by: z.number(),
		behind_by: z.number(),
		total_commits: z.number(),
		html_url: z.string(),
		base_sha: z.string(),
		merge_base_sha: z.string(),
		page: z.number(),
		commits: z.array(
			z.object({
				sha: z.string(),
				html_url: z.string(),
				message: z.string(),
				author: z.string(),
				date: z.string(),
			}),
		),
		files: z.array(zGitHubFileDiff),
	}),
} as const satisfies ToolDefinition;

const display: ToolDisplay<typeof github_compare> = {
	status: ({ input }) => [
		["Comparing", "Compared"],
		{
			count: ["revision range", "revision ranges"],
			subject: `${input.owner ?? ""}/${input.repository ?? ""}: ${input.base ?? ""}...${input.head ?? ""}`,
		},
	],
	output: ({ output }) =>
		GitHubSourceUtils.parse(github_compare.name, output).map((source) => ({
			type: "web",
			source,
		})),
};

export const createGitHubCompareTool: ToolFactory<
	Tool<typeof github_compare, { github: GitHubCapability }>
> = (options) => ({
	...github_compare,
	...options,
	display,
	execute: async ({ input }) => {
		const page = GitHubToolUtils.page(input.page);
		const comparison = await GitHubToolUtils.request({
			github: options.capabilities.github,
			path: GitHubToolUtils.repositoryPath({
				...input,
				suffix: `/compare/${GitHubToolUtils.segment(`${input.base}...${input.head}`)}`,
			}),
			query: {
				page,
				per_page: GitHubToolUtils.limit(input.max_commits, 30, 50),
			},
			schema: zComparison,
		});

		return [
			{
				type: "json",
				value: {
					status: comparison.status,
					ahead_by: comparison.ahead_by,
					behind_by: comparison.behind_by,
					total_commits: comparison.total_commits,
					html_url: comparison.html_url,
					base_sha: comparison.base_commit.sha,
					merge_base_sha: comparison.merge_base_commit.sha,
					page,
					commits: comparison.commits.map((commit) => ({
						sha: commit.sha,
						html_url: commit.html_url,
						message: GitHubToolUtils.clip(commit.commit.message, 1_000) ?? "",
						author: commit.commit.author.name,
						date: commit.commit.author.date,
					})),
					files: GitHubToolUtils.clipPatches(comparison.files),
				},
			},
		];
	},
});
