import { describe, expect, it } from "vitest";
import { ShellCompletionUtils } from "#client/features/shell/utils/ShellCompletionUtils.ts";

const word = (text: string, dialect: "bash" | "powershell" = "bash") =>
	ShellCompletionUtils.word({ text, offset: text.length, dialect });

describe("ShellCompletionUtils.word", () => {
	it("reads the first word as the command, and the rest as arguments", () => {
		expect(word("gi")).toEqual({
			start: 0,
			text: "gi",
			quote: null,
			isCommand: true,
		});
		expect(word("git sta")).toMatchObject({ start: 4, isCommand: false });
		expect(word("ls ")).toEqual({
			start: 3,
			text: "",
			quote: null,
			isCommand: false,
		});
	});

	it("reads a command again after an operator, a prefix command or an assignment", () => {
		expect(word("ls | gr").isCommand).toBe(true);
		expect(word("make && np").isCommand).toBe(true);
		expect(word("sudo ap").isCommand).toBe(true);
		expect(word("FOO=1 nod").isCommand).toBe(true);
		expect(word("cat < fi").isCommand).toBe(false);
		expect(word("echo hi > ou").isCommand).toBe(false);
	});

	it("takes quotes and escapes out of the word, keeping a quote left open", () => {
		expect(word("cat My\\ Do")).toMatchObject({ text: "My Do", quote: null });
		expect(word('cat "My Do')).toMatchObject({
			start: 4,
			text: "My Do",
			quote: '"',
		});
		expect(word("cat 'it''s")).toMatchObject({ text: "its", quote: "'" });
		expect(word("cat 'it''s", "powershell")).toMatchObject({
			text: "it's",
			quote: "'",
		});
	});

	it("reads a backslash as a separator in PowerShell, and a backtick as the escape", () => {
		expect(word("Get-Content C:\\Us", "powershell")).toMatchObject({
			text: "C:\\Us",
			isCommand: false,
		});
		expect(word("cat My` Do", "powershell").text).toBe("My Do");
	});

	it("reads an option's value as a word of its own", () => {
		expect(word("tool --file=sr")).toMatchObject({ start: 12, text: "sr" });
	});
});

describe("ShellCompletionUtils.quote", () => {
	it("escapes what bash would read otherwise", () => {
		expect(
			ShellCompletionUtils.quote({
				value: "~/My Docs/(1).txt",
				quote: null,
				dialect: "bash",
			}),
		).toEqual({ text: "~/My\\ Docs/\\(1\\).txt", close: "" });
	});

	it("writes inside the quote the word was opened with", () => {
		expect(
			ShellCompletionUtils.quote({
				value: 'say "hi"',
				quote: '"',
				dialect: "bash",
			}),
		).toEqual({ text: '"say \\"hi\\"', close: '"' });
		expect(
			ShellCompletionUtils.quote({
				value: "it's",
				quote: "'",
				dialect: "bash",
			}),
		).toEqual({ text: "'it'\\''s", close: "'" });
	});

	it("quotes a PowerShell word that needs it", () => {
		expect(
			ShellCompletionUtils.quote({
				value: "C:\\My Docs\\a.txt",
				quote: null,
				dialect: "powershell",
			}),
		).toEqual({ text: "'C:\\My Docs\\a.txt", close: "'" });
		expect(
			ShellCompletionUtils.quote({
				value: "C:\\src",
				quote: null,
				dialect: "powershell",
			}),
		).toEqual({ text: "C:\\src", close: "" });
	});
});

describe("ShellCompletionUtils.split", () => {
	it("splits a path into the directory to list and the start of a name", () => {
		expect(
			ShellCompletionUtils.split({ path: "src/fe", dialect: "bash" }),
		).toEqual({ directory: "src/", name: "fe", separator: "/" });
		expect(ShellCompletionUtils.split({ path: "fe", dialect: "bash" })).toEqual(
			{
				directory: "",
				name: "fe",
				separator: undefined,
			},
		);
		expect(
			ShellCompletionUtils.split({
				path: "C:\\Users\\me",
				dialect: "powershell",
			}),
		).toMatchObject({ directory: "C:\\Users\\", name: "me", separator: "\\" });
	});
});

describe("ShellCompletionUtils.match", () => {
	it("matches as written, else whatever the case, leaving hidden names out", () => {
		const names = ["README.md", "readme.txt", ".env", "src"];
		expect(ShellCompletionUtils.match({ names, start: "re" })).toEqual([
			"readme.txt",
		]);
		expect(ShellCompletionUtils.match({ names, start: "RE" })).toEqual([
			"README.md",
		]);
		expect(ShellCompletionUtils.match({ names, start: "" })).toEqual([
			"README.md",
			"readme.txt",
			"src",
		]);
		expect(ShellCompletionUtils.match({ names, start: "." })).toEqual([".env"]);
	});
});

describe("ShellCompletionUtils.sharedStart", () => {
	it("is as much as every value starts with", () => {
		expect(ShellCompletionUtils.sharedStart(["src/", "srv", "sr"])).toBe("sr");
		expect(ShellCompletionUtils.sharedStart(["a", "b"])).toBe("");
		expect(ShellCompletionUtils.sharedStart([])).toBe("");
	});
});
