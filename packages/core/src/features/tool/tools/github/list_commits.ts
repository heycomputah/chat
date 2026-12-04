import { z } from "zod";
import type { GitHubCapability } from "#core/core/types/capability.ts";
import type { ToolDisplay } from "#core/features/tool/types/display.ts";
import type {
	Tool,
	ToolDefinition,
	ToolFactory,
} from "#core/features/tool/types/tool.ts";
import { GitHubSourceUtils } from "#core/features/tool/utils/GitHubSourceUtils.ts";
import {
	GitHubToolUtils,
	zGitHubUser,
} from "#core/features/tool/utils/GitHubToolUtils.ts";

const zCommit = z.object({
	sha: z.string(),
	html_url: z.string(),
	author: zGitHubUser,
	committer: zGitHubUser,
	commit: z.object({
		message: z.string(),
		author: z.object({
			name: z.string(),
			email: z.string(),
			date: z.string(),
		}),
		committer: z.object({
			name: z.string(),
			email: z.string(),
			date: z.string(),
		}),
	}),
});

export const github_list_commits = {
	name: "github_list_commits",
	description:
		"List recent commits in a GitHub repository, optionally starting from a branch/tag/SHA or limited to a file path. Long commit messages are shortened; use github_view_commit for one in full.",
	input: z.object({
		owner: z.string(),
		repository: z.string(),
		ref: z.string().optional().describe("Branch, tag, or commit SHA."),
		path: z.string().optional().describe("Only commits touching this path."),
		page: z.number().optional(),
		limit: z
			.number()
			.optional()
			.describe("Commits to return (default 20, at most 50)."),
	}),
	output: z.object({
		sha: z.string(),
		html_url: z.string(),
		message: z.string(),
		author: z.object({
			name: z.string(),
			login: z.string().nullable(),
			date: z.string(),
		}),
		committer: z.object({
			name: z.string(),
			login: z.string().nullable(),
			date: z.string(),
		}),
	}),
} as const satisfies ToolDefinition;

const display: ToolDisplay<typeof github_list_commits> = {
	status: ({ input }) => [
		["Listing commits in", "Listed commits in"],
		{
			count: ["repository", "repositories"],
			subject: `${input.owner ?? ""}/${input.repository ?? ""}${input.ref ? ` @ ${input.ref}` : ""}${input.path ? `/${input.path}` : ""}`,
		},
	],
	output: ({ output }) =>
		GitHubSourceUtils.parse(github_list_commits.name, output).map((source) => ({
			type: "web",
			source,
		})),
};

export const createGitHubListCommitsTool: ToolFactory<
	Tool<typeof github_list_commits, { github: GitHubCapability }>
> = (options) => ({
	...github_list_commits,
	...options,
	display,
	execute: async ({ input }) => {
		const commits = await GitHubToolUtils.request({
			github: options.capabilities.github,
			path: GitHubToolUtils.repositoryPath({
				...input,
				suffix: "/commits",
			}),
			query: {
				sha: input.ref,
				path: input.path,
				page: GitHubToolUtils.page(input.page),
				per_page: GitHubToolUtils.limit(input.limit, 20, 50),
			},
			schema: z.array(zCommit),
		});

		return commits.map((commit) => ({
			type: "json" as const,
			value: {
				sha: commit.sha,
				html_url: commit.html_url,
				message: GitHubToolUtils.clip(commit.commit.message, 1_000) ?? "",
				author: {
					name: commit.commit.author.name,
					login: commit.author?.login ?? null,
					date: commit.commit.author.date,
				},
				committer: {
					name: commit.commit.committer.name,
					login: commit.committer?.login ?? null,
					date: commit.commit.committer.date,
				},
			},
		}));
	},
});
