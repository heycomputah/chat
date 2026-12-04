import type { Capabilities } from "#core/core/types/capability.ts";
import { PathUtils } from "#core/features/file/utils/PathUtils.ts";
import { createActionsToolset } from "#core/features/tool/tools/actions.ts";
import { createBrowserToolset } from "#core/features/tool/tools/browser.ts";
import { createComputerToolset } from "#core/features/tool/tools/computer.ts";
import { createGitHubToolset } from "#core/features/tool/tools/github.ts";
import { createLaunchToolset } from "#core/features/tool/tools/launch.ts";
import { createLegiscanToolset } from "#core/features/tool/tools/legiscan.ts";
import { createMemoriesToolset } from "#core/features/tool/tools/memories.ts";
import { createPlanToolset } from "#core/features/tool/tools/plan.ts";
import { createQuestionsToolset } from "#core/features/tool/tools/questions.ts";
import { edit_file } from "#core/features/tool/tools/shell/edit_file.ts";
import { glob_files } from "#core/features/tool/tools/shell/glob_files.ts";
import { read_files } from "#core/features/tool/tools/shell/read_files.ts";
import { search_files } from "#core/features/tool/tools/shell/search_files.ts";
import { shell_exec } from "#core/features/tool/tools/shell/shell_exec.ts";
import { write_file } from "#core/features/tool/tools/shell/write_file.ts";
import { createShellToolset } from "#core/features/tool/tools/shell.ts";
import { createSubagentsToolset } from "#core/features/tool/tools/subagents.ts";
import { createTerminalToolset } from "#core/features/tool/tools/terminal.ts";
import { createWebToolset } from "#core/features/tool/tools/web.ts";
import type { Toolset } from "#core/features/tool/types/tool.ts";

/**
 * The options a toolset factory is built from, worked out from the capabilities
 * the message actually has.
 *
 * `needs` are the capabilities the toolset cannot work without — one of them is
 * enough, so the shell toolset, happy with either shell, names both. Tools are
 * typed against what they need and only ever run inside a valid toolset, so a
 * missing capability is passed along as the nothing it is rather than faked.
 */
const forToolset = <TNeeds extends keyof Capabilities>({
	capabilities,
	needs,
	instructions,
}: {
	capabilities: Capabilities;
	needs: readonly TNeeds[];
	instructions: string;
}) => ({
	instructions,
	capabilities: capabilities as Required<Pick<Capabilities, TNeeds>>,
	status: { valid: needs.some((need) => !!capabilities[need]) },
});

export const ToolService = {
	getTools: async ({
		capabilities,
	}: {
		capabilities: Capabilities;
	}): Promise<Toolset<any>[]> => {
		const local = capabilities.shell?.environment?.();

		return await Promise.all([
			await createLegiscanToolset(
				forToolset({
					capabilities,
					needs: ["legiscan"],
					instructions:
						"Use LegiScan to discover state or US congressional sessions, summarize session legislation, and check bill status. Resolve the jurisdiction and session first; use bill IDs from that session. Session lists provide current statuses and latest actions, not transcripts of debate. Follow pagination for broad summaries, inspect bill history for specific milestones, distinguish chamber passage from enactment, and cite the returned source URLs.",
				}),
			),
			await createGitHubToolset(
				forToolset({
					capabilities,
					needs: ["github"],
					instructions:
						"Use GitHub tools for focused repository exploration: inspect repository metadata and releases, read remote files, review commit diffs, and investigate issues or pull requests. Prefer them over general web tools for GitHub repository content. All GitHub tools are read-only.",
				}),
			),

			await createActionsToolset(
				forToolset({
					capabilities,
					needs: ["actions", "persistence"],
					instructions:
						"Actions are recurring prompts, good for reminders and regular updates on topics. When a topic would benefit from such updates, ask the user if they'd like an action.",
				}),
			),

			await createMemoriesToolset(
				forToolset({
					capabilities,
					// Embeddings only sharpen the search, so they are not required.
					needs: ["memories", "persistence"],
					instructions:
						"Use these tools to manage memories about the user or to search prior memories/chats when it would improve a response.",
				}),
			),

			await createWebToolset(
				forToolset({
					capabilities,
					needs: ["web"],
					instructions:
						"You have full access to the web. While you should rely training knowledge for basic, historical, and static facts, always search when a topic could benefit from a more well-rounded or up-to-date answer.",
				}),
			),

			await createBrowserToolset(
				forToolset({
					capabilities,
					needs: ["browser"],
					instructions:
						"You can drive a real browser on the user's machine. Use it to interact with pages — sign-in flows, forms, web apps, the user's local dev servers — or when a page needs JavaScript to render; for simply reading or searching the web, prefer the web tools. Batch predictable steps into one call, read the tree before acting on a page you have not seen, and take a screenshot when layout or visual state matters. Ask before submitting anything on the user's behalf that cannot be undone.",
				}),
			),

			await createComputerToolset(
				forToolset({
					capabilities,
					needs: ["computer"],
					instructions:
						"You can use the apps on the user's computer — to test and debug what they are building, or to do something in an app for them. It is their real machine and their open windows, so prefer the shell, browser and web tools whenever they can do the job, and stay in the apps the user asked about. Batch predictable steps into one call, read a window before acting in it, and take a screenshot when layout or visual state matters. Never type passwords or other secrets, and ask before anything that cannot be undone — sending, deleting, buying, or changing settings.",
				}),
			),

			await createTerminalToolset(
				forToolset({
					capabilities,
					needs: ["terminal"],
					instructions:
						"You can run and drive interactive terminal programs on the user's machine — TUIs, REPLs, prompts, anything you have to type into or watch — in tmux sessions. Use `terminal` for those rather than a plain shell command or tmux by hand, and keep commands that just print and exit to the shell. Wait for what you expect rather than sleeping. When you open a session the user may want to watch, tell them its attach command.",
				}),
			),

			await createLaunchToolset(
				forToolset({
					capabilities,
					needs: ["launch"],
					instructions:
						"The project's launches (listed in <launches>) are scripts the user set up for it — dev servers, watchers, workers — that run on their machine and outlive any one message. Use the `launch` tool to start, stop, restart or signal them, and to see whether they are running, on which ports, and what they printed, rather than running the same scripts through the shell. The listing says nothing about whether they are running: ask the tool, every time it matters, since the user can start and stop them too.",
				}),
			),

			await createShellToolset(
				forToolset({
					capabilities,
					needs: ["shell", "chatShell"],
					instructions: `You have access to filesystem and shell tools in the following contexts:
${capabilities.shell ? `- Anything OUTSIDE of \`${PathUtils.mount}\` (except for \`/mnt\` paths that are part of the user's local system, e.g. \`/mnt/c\` in WSL): the user's local shell. Use this any time you need to work with the user's local files or system.${local ? ` It is ${local.label}${local.dialect === "powershell" ? ", so write commands for PowerShell, not bash" : ""}.` : ""}` : ""}
${capabilities.chatShell ? `- Anything INSIDE of \`${PathUtils.mount}\`: the virtual chat shell. Use this any time you need a scratch pad or to access the user's uploads.` : ""}

The virtual chat (\`${PathUtils.mount}\`) filesystem holds three trees:
- \`${PathUtils.mount}/uploads/<id>\` — files the user uploaded or cloned. Read only.
- \`${PathUtils.mount}/skills/<id>\` — the skills this message is configured with. Read only.
- \`${PathUtils.mount}/chat/<id>\` — this chat's own working directory, and the only place you can write.
To change a file from an upload or a skill, \`cp\` it into the chat's directory first and work on the copy; the original stays as it is for every other chat that uses it.

Finding things: \`${glob_files.name}\` for a glob when you want to see how the tree is laid out, and \`${search_files.name}\` for contents — its default \`relevance\` mode when you know what the code does but not what it says, \`regex\` or \`literal\` when you know the exact text or pattern. Searches skip dependency, build, generated, minified and git-ignored files, and report what they left out — when results are truncated, narrow the query or pass \`include\` instead of asking for more results.
Reading: \`${read_files.name}\` reads files and lists directories, every path you need in one call. A text file comes back as a window of lines: page through a long one with \`offset\` and \`limit\`, and search for what you need first rather than reading a large file end to end.
Changing files: read the part of a file you are about to change, then use \`${edit_file.name}\`, giving it enough surrounding context that \`old_string\` occurs exactly once. For several changes, make several calls in one turn — they run in order. Its result shows the edited lines, so there is no need to re-read the file afterwards. Use \`${write_file.name}\` to create a file or replace all of it, and \`mv\` or \`rm\` through \`${shell_exec.name}\` to move or delete one.

Always use ${read_files.name}, ${glob_files.name} and ${search_files.name} over \`ls\`, \`cat\`, \`find\`, and \`grep\`, and ${edit_file.name} and ${write_file.name} over \`sed\`, heredocs and redirects.
${search_files.name} reads text, so it passes over images, archives, databases and build output. When you need to know what files exist rather than what they say — and whenever an attachment is a directory the user sent you — use ${glob_files.name} or ${read_files.name}, which hide nothing of the sort.
When working in a codebase, look before you act: find the relevant files, read the parts you are about to change, then make the smallest edit that does the job. Say what you changed and how you verified it. When a search or a file comes back truncated, ask a narrower question rather than pulling in more of it — context you spend on noise is context you no longer have for the task.

For all file-related tools, the filesystem will be detected automatically from the path provided.
For \`${shell_exec.name}\` specifically, you MUST specify \`mnt: true\` to run in the virtual \`${PathUtils.mount}\` filesystem, or \`mnt: false\` to run in the user's local filesystem. Changing directory in one does not change the other.${capabilities.shell ? " In the local shell every command starts in the user's primary folder, and a `cd` does not carry over to the next command, so chain it with `&&` when you need it." : ""} Use absolute paths for file tools.`,
				}),
			),

			// A plan needs nothing of the host either.
			await createPlanToolset({
				instructions: "",
				capabilities: void 0,
				status: { valid: true },
			}),

			// Asking the user something needs nothing of the host.
			await createQuestionsToolset({
				instructions:
					"You can ask the user questions mid-response, best used for getting more information or clarifying their intent before continuing.",
				capabilities: void 0,
				status: { valid: true },
			}),

			await createSubagentsToolset(
				forToolset({
					capabilities,
					needs: ["subagents"],
					instructions:
						"You can spawn subagents to do work for you and come back with a result. Use this for tasks that require a lot of context, such as exploring a codebase, to keep your context clean so you can focus on reasoning.",
				}),
			),
		]);
	},
} as const;
