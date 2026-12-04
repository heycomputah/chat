import type { DeepPartial } from "#core/core/types/common.ts";
import type { zAgentContext } from "#core/features/agent/types/agent.ts";
import type { zSettings } from "#core/features/data/types/user.ts";
import { createShell } from "#core/features/file/services/FileSearchService.test.ts";
import { FileUtils } from "#core/features/file/utils/FileUtils.ts";
import { createEditFileTool } from "#core/features/tool/tools/shell/edit_file.ts";
import { createGlobFilesTool } from "#core/features/tool/tools/shell/glob_files.ts";
import { createReadFilesTool } from "#core/features/tool/tools/shell/read_files.ts";
import { createSearchFilesTool } from "#core/features/tool/tools/shell/search_files.ts";
import { createShellExecTool } from "#core/features/tool/tools/shell/shell_exec.ts";
import { createWriteFileTool } from "#core/features/tool/tools/shell/write_file.ts";

const context = {} as zAgentContext;

const write = (path: string, content = "new") => ({ path, content });

const edit = (input: {
	path: string;
	old_string: string;
	new_string: string;
}) => input;

const contextWithFolder = (path: string | null, whitelist: boolean = true) => {
	return {
		chat: {
			project:
				path === null
					? null
					: { title: null, settings: { folders: [{ path, whitelist }] } },
		},
	} satisfies DeepPartial<zAgentContext> as zAgentContext;
};

const contextWithSettings = (user: zSettings, folder?: zSettings) => {
	return {
		user: { settings: user },
		chat: { project: folder ? { title: null, settings: folder } : null },
	} satisfies DeepPartial<zAgentContext> as zAgentContext;
};

describe("shell", () => {
	it("returns a window of a long file and says how to read on", async () => {
		const shell = createShell({
			"/project/long.ts": Array.from(
				{ length: 5_000 },
				(_, index) => `line ${index + 1}`,
			).join("\n"),
		});
		const tool = await createReadFilesTool({ capabilities: { shell } });

		const parts = await tool.execute({
			input: { reads: [{ path: "/project/long.ts" }] },
			feedback: undefined,
			context,
		});

		const file = parts.find((part) => part.type === "file");
		if (file?.type !== "file") throw new Error("Expected a file part");
		const text = FileUtils.getTextFromBytes(file) ?? "";

		expect(text.split("\n")).toHaveLength(1_000);
		expect(parts.at(-1)).toEqual({
			type: "text",
			value: expect.stringContaining("offset 1001"),
		});
	});

	it("refuses to pull an oversized binary into the conversation", async () => {
		const shell = createShell({
			"/project/blob.psd": new Uint8Array(6_000_000),
		});
		const tool = await createReadFilesTool({ capabilities: { shell } });

		await expect(
			tool.execute({
				input: { reads: [{ path: "/project/blob.psd" }] },
				feedback: undefined,
				context,
			}),
		).rejects.toThrow(/too large/);
	});

	it("caps a directory listing and says it did", async () => {
		const files: Record<string, string> = {};
		for (let index = 0; index < 300; index++) {
			files[`/project/file-${index}.ts`] = "x";
		}
		const tool = await createReadFilesTool({
			capabilities: { shell: createShell(files) },
		});

		const parts = await tool.execute({
			input: { reads: [{ path: "/project", max_results: 50 }] },
			feedback: undefined,
			context,
		});

		const listing = parts[0];
		if (listing?.type !== "json") throw new Error("Expected a listing");
		expect(listing.value.entries).toHaveLength(50);
		expect(parts.at(-1)).toEqual({
			type: "text",
			value: expect.stringContaining("Showing 50 of 300"),
		});
	});

	it("reads files and directories together, failing only what fails", async () => {
		const shell = createShell({
			"/project/a.ts": "one\ntwo",
			"/project/src/b.ts": "b",
		});
		const tool = await createReadFilesTool({ capabilities: { shell } });

		const parts = await tool.execute({
			input: {
				reads: [
					{ path: "/project/a.ts", line_numbers: true },
					{ path: "/project/missing.ts" },
					{ path: "/project/src" },
				],
			},
			feedback: undefined,
			context,
		});

		const json = parts.flatMap((part) =>
			part.type === "json" ? [part.value] : [],
		);
		expect(json[0]).toEqual({ path: "/project/a.ts" });
		expect(json[1]).toMatchObject({
			path: "/project/missing.ts",
			error: expect.any(String),
		});
		expect(json[2]?.entries?.map((entry) => entry.path)).toEqual([
			expect.stringContaining("b.ts"),
		]);

		const file = parts.find((part) => part.type === "file");
		if (file?.type !== "file") throw new Error("Expected a file part");
		expect(FileUtils.getTextFromBytes(file)).toBe("1. one\n2. two");
	});

	it("fails a read that fails every path", async () => {
		const tool = await createReadFilesTool({
			capabilities: { shell: createShell({}) },
		});

		await expect(
			tool.execute({
				input: { reads: [{ path: "/project/missing.ts" }] },
				feedback: undefined,
				context,
			}),
		).rejects.toThrow();
	});

	it("truncates the middle of very long command output", async () => {
		const shell = {
			...createShell({}),
			exec: async () => ({
				code: 0,
				stdout: Array.from(
					{ length: 5_000 },
					(_, index) => `out ${index}`,
				).join("\n"),
				stderr: "",
			}),
		};
		const tool = await createShellExecTool({ capabilities: { shell } });

		const parts = await tool.execute({
			input: { command: "noisy", mnt: false },
			feedback: undefined,
			context,
		});

		const result = parts[0];
		if (result?.type !== "json") throw new Error("Expected a JSON result");
		expect(result.value.stdout).toContain("out 0");
		expect(result.value.stdout).toContain("out 4999");
		expect(result.value.stdout).toContain("characters of stdout omitted");
		expect(result.value.stdout.length).toBeLessThan(25_000);
	});

	it("reports command output as it arrives, and again in the result", async () => {
		const shell = {
			...createShell({}),
			exec: async ({
				stream,
			}: Parameters<ReturnType<typeof createShell>["exec"]>[0]) => {
				stream?.({ type: "stdout", value: "working" });
				stream?.({ type: "stderr", value: "careful" });
				stream?.({ type: "stdout", value: " done\n" });
				return { code: 0, stdout: "working done\n", stderr: "careful" };
			},
		};
		const tool = await createShellExecTool({ capabilities: { shell } });

		const chunks: { type: string; value: string }[] = [];
		const parts = await tool.execute({
			input: { command: "work", mnt: false },
			feedback: undefined,
			context,
			stream: (mutation) => {
				if (mutation.mode === "append") chunks.push(mutation.data);
				else if (mutation.mode === "replace")
					chunks[chunks.length - 1] = mutation.data;
			},
		});

		expect(chunks).toEqual([
			{ type: "stdout", value: "working" },
			{ type: "stderr", value: "careful" },
			{ type: "stdout", value: " done" },
			{ type: "stdout", value: "" },
		]);

		const result = parts[0];
		if (result?.type !== "json") throw new Error("Expected a JSON result");
		expect(result.value).toEqual({
			code: 0,
			stdout: "working done\n",
			stderr: "careful",
		});
	});

	it("reports search coverage alongside the matches", async () => {
		const shell = createShell({
			"/project/a.ts": "const needle = 1;\n",
			"/project/b.ts": "nothing here\n",
		});
		const tool = await createSearchFilesTool({ capabilities: { shell } });

		const parts = await tool.execute({
			input: { path: "/project", query: "needle", mode: "regex" },
			feedback: undefined,
			context,
		});

		expect(parts[0]).toEqual({
			type: "json",
			value: {
				path: "/project/a.ts",
				snippet: "1: const needle = 1;",
				matches: 1,
			},
		});
		expect(parts.at(-1)).toEqual({
			type: "text",
			value: expect.stringContaining("Searched 2 of 2 file(s)"),
		});
	});

	it("lists paths matching a glob", async () => {
		const shell = createShell({
			"/project/src/a.test.ts": "a",
			"/project/src/a.ts": "b",
		});
		const tool = await createGlobFilesTool({ capabilities: { shell } });

		const parts = await tool.execute({
			input: { path: "/project", pattern: "**/*.test.ts" },
			feedback: undefined,
			context,
		});

		expect(parts).toEqual([
			{
				type: "json",
				value: "/project/src/a.test.ts",
			},
		]);
	});

	it("checks edits when they run, after what earlier calls in the turn did", async () => {
		const shell = createShell({});
		const writer = await createWriteFileTool({ capabilities: { shell } });
		const editor = await createEditFileTool({ capabilities: { shell } });
		const first = edit({
			path: "/project/a.ts",
			old_string: "one",
			new_string: "uno",
		});
		const second = edit({
			path: "/project/a.ts",
			old_string: "uno two",
			new_string: "uno dos",
		});
		const missing = edit({
			path: "/project/a.ts",
			old_string: "four",
			new_string: "cuatro",
		});

		// The turn's calls are all validated before any of them runs.
		const input = write("/project/a.ts", "one two three");
		await writer.validate?.({ input, context });
		for (const call of [first, second, missing])
			await expect(
				editor.validate?.({ input: call, context }),
			).resolves.toBeDefined();

		await writer.execute({ input, feedback: undefined, context });
		await editor.execute({ input: first, feedback: undefined, context });
		await editor.execute({ input: second, feedback: undefined, context });
		await expect(
			editor.execute({ input: missing, feedback: undefined, context }),
		).rejects.toThrow(/not found in file/);

		const file = await shell.readFile({ path: "/project/a.ts" });
		expect(FileUtils.getTextFromBytes(file)).toBe("uno dos three");
	});

	it("passes check for an edit, without writing it until it runs", async () => {
		const shell = createShell({ "/project/a.ts": "const a = 1;\n" });
		const tool = await createEditFileTool({
			capabilities: { shell },
		});
		const input = edit({
			path: "/project/a.ts",
			old_string: "const a = 1;",
			new_string: "const a = 2;",
		});

		await expect(
			tool.validate?.({ input, context }),
		).resolves.not.toBeUndefined();

		const before = await shell.readFile({ path: "/project/a.ts" });
		expect(FileUtils.getTextFromBytes(before)).toBe("const a = 1;\n");

		await tool.execute({ input, feedback: undefined, context });

		const after = await shell.readFile({ path: "/project/a.ts" });
		expect(FileUtils.getTextFromBytes(after)).toBe("const a = 2;\n");
	});

	it("skips approval for file writes inside the active folder when enabled", async () => {
		const tool = await createWriteFileTool({
			capabilities: { shell: createShell({}) },
		});

		await expect(
			tool.validate?.({
				input: write("/project/src/new.ts"),
				context: contextWithFolder("/project", true),
			}),
		).resolves.toEqual({ approval: false });

		await expect(
			tool.validate?.({
				input: write("/project/src/new.ts"),
				context: contextWithFolder("/project", false),
			}),
		).resolves.toEqual({ approval: true });
	});

	it("treats filesystem roots as active folders", async () => {
		const tool = await createWriteFileTool({
			capabilities: { shell: createShell({}) },
		});

		await expect(
			tool.validate?.({
				input: write("/new.ts"),
				context: contextWithFolder("/"),
			}),
		).resolves.toEqual({ approval: false });
		await expect(
			tool.validate?.({
				input: write("c:\\project\\new.ts"),
				context: contextWithFolder("C:\\PROJECT"),
			}),
		).resolves.toEqual({ approval: false });
	});

	it("skips approval for file edits inside the active folder", async () => {
		const tool = await createEditFileTool({
			capabilities: {
				shell: createShell({ "/project/src/a.ts": "const a = 1;\n" }),
			},
		});

		await expect(
			tool.validate?.({
				input: edit({
					path: "/project/src/a.ts",
					old_string: "const a = 1;",
					new_string: "const a = 2;",
				}),
				context: contextWithFolder("/project"),
			}),
		).resolves.toEqual({ approval: false });
	});

	it("skips approval for writes inside app-wide or folder writable folders", async () => {
		const tool = await createWriteFileTool({
			capabilities: { shell: createShell({}) },
		});
		const validate = (path: string, context: zAgentContext) =>
			tool.validate?.({ input: write(path), context });
		const context = contextWithSettings(
			{
				folders: [
					{ path: "/app", whitelist: true },
					{ path: "/shared", whitelist: true },
				],
			},
			{
				folders: [
					{ path: "/project", whitelist: true },
					{ path: "/shared", whitelist: false },
				],
			},
		);

		await expect(validate("/app/new.ts", context)).resolves.toEqual({
			approval: false,
		});
		await expect(validate("/project/new.ts", context)).resolves.toEqual({
			approval: false,
		});
		// The folder's own entry wins over the app-wide one for the same path.
		await expect(validate("/shared/new.ts", context)).resolves.toEqual({
			approval: true,
		});
	});

	it("skips approval for commands matching a whitelist pattern", async () => {
		const tool = await createShellExecTool({
			capabilities: { shell: createShell({}) },
		});
		const validate = (command: string) =>
			tool.validate?.({
				input: { command, mnt: false },
				context: contextWithSettings(
					{ commands: [{ command: "npm run *", whitelist: true }] },
					{ commands: [{ command: "pnpm test", whitelist: true }] },
				),
			});

		await expect(validate("npm run build && pnpm test")).resolves.toEqual({
			approval: false,
		});
		await expect(validate("echo $(npm run lint)")).resolves.toEqual({
			approval: false,
		});
		await expect(validate("pnpm test --watch")).resolves.toEqual({
			approval: true,
		});
		await expect(validate("npm run build && rm -rf dist")).resolves.toEqual({
			approval: true,
		});
	});

	it("requires approval for file writes outside the active folder", async () => {
		const tool = await createWriteFileTool({
			capabilities: { shell: createShell({}) },
		});
		const input = write("/project-other/new.ts");

		await expect(
			tool.validate?.({ input, context: contextWithFolder("/project") }),
		).resolves.toEqual({ approval: true });
		await expect(
			tool.validate?.({ input, context: contextWithFolder(null) }),
		).resolves.toEqual({ approval: true });
	});

	it("requires approval when a file path escapes the active folder", async () => {
		const tool = await createWriteFileTool({
			capabilities: { shell: createShell({}) },
		});

		await expect(
			tool.validate?.({
				input: write("/project/src/../../outside.ts", "outside"),
				context: contextWithFolder("/project"),
			}),
		).resolves.toEqual({ approval: true });
	});

	it.each([
		["/var/folders/user/T", "/var/folders/user/T/scratch.txt", false],
		["/var/folders/user/T", "/var/folders/user/T/../outside.txt", true],
		["/var/folders/user/T", "/var/folders/user/T-other/scratch.txt", true],
		["C:/Users/me/Temp", "c:/users/ME/temp/scratch.txt", false],
		["C:/Users/me/Temp", "C:/Users/me/Temp/../outside.txt", true],
		["/scratch", "./scratch.txt", false],
	])("checks OS temp directory %s for %s", async (tmpdir, path, approval) => {
		const tool = await createWriteFileTool({
			capabilities: {
				shell: {
					...createShell({}),
					tmpdir: async () => tmpdir,
					cwd: async () => "/scratch",
				},
			},
		});
		await expect(
			tool.validate?.({ input: write(path), context: contextWithFolder(null) }),
		).resolves.toEqual({ approval });
	});

	it("compares native paths using the shell's spelling of the temp directory", async () => {
		const tool = await createWriteFileTool({
			capabilities: {
				shell: {
					...createShell({}),
					tmpdir: async () => "/c/Users/me/Temp",
					toShellPath: ({ path }) => path.replace(/^C:/, "/c"),
				},
			},
		});
		await expect(
			tool.validate?.({
				input: write("C:/Users/me/Temp/a.txt"),
				context: contextWithFolder(null),
			}),
		).resolves.toEqual({ approval: false });
	});

	it("skips approval for a whitelisted command", async () => {
		const tool = await createShellExecTool({
			capabilities: { shell: createShell({}) },
		});

		await expect(
			tool.validate?.({ input: { command: "ls -la", mnt: false }, context }),
		).resolves.toEqual({ approval: false });
	});

	it("skips approval for a chain of whitelisted commands", async () => {
		const tool = await createShellExecTool({
			capabilities: { shell: createShell({}) },
		});

		await expect(
			tool.validate?.({
				input: {
					command: "git status && git diff && cat README.md",
					mnt: false,
				},
				context,
			}),
		).resolves.toEqual({ approval: false });
	});

	it("requires approval for a command outside the whitelist", async () => {
		const tool = await createShellExecTool({
			capabilities: { shell: createShell({}) },
		});

		await expect(
			tool.validate?.({ input: { command: "rm -rf /", mnt: false }, context }),
		).resolves.toEqual({ approval: true });
	});

	it("requires approval when any command in a chain is unsafe", async () => {
		const tool = await createShellExecTool({
			capabilities: { shell: createShell({}) },
		});

		await expect(
			tool.validate?.({
				input: { command: "ls && rm -rf /", mnt: false },
				context,
			}),
		).resolves.toEqual({ approval: true });
	});

	it("requires approval for commands using unparsed shell features", async () => {
		const tool = await createShellExecTool({
			capabilities: { shell: createShell({}) },
		});

		await expect(
			tool.validate?.({
				input: { command: "ls | rm -rf /", mnt: false },
				context,
			}),
		).resolves.toEqual({ approval: true });
	});
});
