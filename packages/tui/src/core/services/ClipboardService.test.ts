import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { setText } from "@crosscopy/clipboard";
import { vi } from "vitest";
import { ClipboardService } from "#tui/core/services/ClipboardService.ts";
import { ClipboardUtils } from "#tui/core/utils/ClipboardUtils.ts";

vi.mock("@crosscopy/clipboard", () => ({
	setText: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

vi.mock("#tui/core/utils/ProcessUtils.ts", async (importOriginal) => {
	const { ProcessUtils } =
		await importOriginal<typeof import("#tui/core/utils/ProcessUtils.ts")>();
	return {
		ProcessUtils: {
			...ProcessUtils,
			which: (name: string) => name === "xclip",
		},
	};
});

const platform = process.platform;
const setPlatform = (value: NodeJS.Platform) =>
	Object.defineProperty(process, "platform", { value, configurable: true });

afterEach(() => {
	setPlatform(platform);
	vi.unstubAllEnvs();
	vi.clearAllMocks();
});

/** A spawned tool that prints `stdout` for each command it is run with. */
const fakeTools = (stdout: (args: string[]) => string | Buffer) => {
	const written: { args: string[]; input: string }[] = [];
	vi.mocked(spawn).mockImplementation(((_program: string, args: string[]) => {
		const child = Object.assign(new EventEmitter(), {
			stdout: new PassThrough(),
			stdin: new PassThrough(),
			kill: vi.fn(),
			unref: vi.fn(),
		});
		const chunks: Buffer[] = [];
		child.stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
		child.stdin.on("finish", () => {
			written.push({ args, input: Buffer.concat(chunks).toString() });
			child.emit("exit", 0);
		});
		if (args.includes("-o")) {
			setImmediate(() => {
				child.stdout.end(stdout(args));
				child.emit("close", 0);
			});
		}
		return child;
	}) as unknown as typeof spawn);
	return written;
};

describe("on macOS and Windows", () => {
	beforeEach(() => setPlatform("darwin"));

	it("copies plain text without terminal formatting, preserving whitespace", async () => {
		await ClipboardService.copy(
			"\x1b[1;31mred\x1b[0m\ttext\n\x1b]8;;https://example.com\x07link\x1b]8;;\x07",
		);

		expect(setText).toHaveBeenCalledWith("red\ttext\nlink");
	});

	it("leaves ordinary code and backslash escapes intact", async () => {
		await ClipboardService.copy("const color = '\\x1b[31m';\n\treturn color;");

		expect(setText).toHaveBeenCalledWith(
			"const color = '\\x1b[31m';\n\treturn color;",
		);
	});
});

describe("on Linux", () => {
	beforeEach(() => {
		setPlatform("linux");
		vi.stubEnv("WAYLAND_DISPLAY", "");
		vi.stubEnv("DISPLAY", ":0");
	});

	it("copies through the desktop's tool rather than the native module", async () => {
		const written = fakeTools(() => "");

		await ClipboardService.copy("\x1b[1mhello\x1b[0m");

		expect(setText).not.toHaveBeenCalled();
		expect(written).toEqual([
			{
				args: [
					"-selection",
					"clipboard",
					"-target",
					"text/plain;charset=utf-8",
					"-i",
				],
				input: "hello",
			},
		]);
	});

	it("reads copied files as local paths ahead of their icon", async () => {
		fakeTools((args) =>
			args.includes("TARGETS")
				? "TARGETS\nimage/png\ntext/uri-list\nUTF8_STRING\n"
				: "file:///home/me/My%20Pictures/red.png\r\n",
		);

		await expect(ClipboardService.read()).resolves.toEqual({
			type: "files",
			paths: ["/home/me/My Pictures/red.png"],
		});
	});

	it("reads text when that is all the clipboard holds", async () => {
		fakeTools((args) => (args.includes("TARGETS") ? "UTF8_STRING\n" : "hi"));

		await expect(ClipboardService.read()).resolves.toEqual({
			type: "text",
			text: "hi",
		});
	});
});

it("keeps only local files from a copied file list", () => {
	expect(
		ClipboardUtils.paths(
			"copy\nfile:///tmp/a%23b.txt\n# comment\nhttps://example.com/c\nfile:///tmp/d",
		),
	).toEqual(["/tmp/a#b.txt", "/tmp/d"]);
});
