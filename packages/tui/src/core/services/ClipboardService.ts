import { FileTypeUtils } from "#core/features/file/utils/FileTypeUtils.ts";
import { ClipboardUtils } from "#tui/core/utils/ClipboardUtils.ts";
import { ProcessUtils } from "#tui/core/utils/ProcessUtils.ts";
import { TuiUtils } from "#tui/core/utils/TuiUtils.ts";

/** What the clipboard was holding when it was read. */
export type ClipboardContent =
	| { type: "files"; paths: string[] }
	| { type: "text"; text: string }
	| { type: "image"; data: Uint8Array<ArrayBuffer> }
	| null;

interface Clipboard {
	/** Hands `data` to the clipboard as `type`, answering whether it took it. */
	write: (data: Uint8Array | string, type: string) => Promise<boolean>;
	read: () => Promise<ClipboardContent>;
}

/**
 * The clipboard of macOS and Windows, reached through their own APIs. Loaded
 * only there: on Linux, `clipboard-rs` beneath it opens an X connection and a
 * thread for every call that it never closes, and the thread that served a
 * copy prints to stdout — over the frame — once anything else copies.
 */
const native: Clipboard = {
	write: async (data, type) => {
		const clipboard = await import("@crosscopy/clipboard");
		if (typeof data === "string") await clipboard.setText(data);
		else if (type.startsWith("image/")) {
			await clipboard.setImageBinary(Array.from(data));
		} else return false;
		return true;
	},
	read: async () => {
		const clipboard = await import("@crosscopy/clipboard");
		if (clipboard.hasFiles()) {
			const paths = (await clipboard.getFiles()).filter(Boolean);
			if (paths.length) return { type: "files", paths };
		}
		if (clipboard.hasImage()) {
			const data = Uint8Array.from(await clipboard.getImageBinary());
			return { type: "image", data };
		}
		if (clipboard.hasText()) {
			return { type: "text", text: await clipboard.getText() };
		}
		return null;
	},
};

/** The formats text is offered as on Linux, best first. */
const TEXT_TYPES = [
	"text/plain;charset=utf-8",
	"UTF8_STRING",
	"text/plain",
	"STRING",
	"TEXT",
];

/** The formats a file manager offers copied files as. */
const FILE_TYPES = ["text/uri-list", "x-special/gnome-copied-files"];

/**
 * The clipboard of a Linux desktop, reached through the tools every desktop
 * has for it: `wl-clipboard` on Wayland, then `xclip` or `xsel` on X11 (or
 * XWayland). Each copy is held by the tool's own background process, which
 * keeps serving it after the app quits, as a copy from any other app would.
 */
const linux = (): Clipboard | null => {
	const wayland = Boolean(process.env.WAYLAND_DISPLAY);
	const x11 = Boolean(process.env.DISPLAY);

	if (wayland && ProcessUtils.which("wl-paste")) {
		return tools({
			types: () => ProcessUtils.output(["wl-paste", "--list-types"]),
			get: (type) =>
				ProcessUtils.output(["wl-paste", "--no-newline", "--type", type]),
			set: (data, type) =>
				ProcessUtils.input(["wl-copy", "--type", type], data),
		});
	}
	if (x11 && ProcessUtils.which("xclip")) {
		const xclip = ["xclip", "-selection", "clipboard"];
		return tools({
			types: () => ProcessUtils.output([...xclip, "-target", "TARGETS", "-o"]),
			get: (type) => ProcessUtils.output([...xclip, "-target", type, "-o"]),
			set: (data, type) =>
				ProcessUtils.input([...xclip, "-target", type, "-i"], data),
		});
	}
	if (x11 && ProcessUtils.which("xsel")) {
		return {
			write: async (data, type) =>
				typeof data === "string" || type.startsWith("text/")
					? ProcessUtils.input(["xsel", "--clipboard", "--input"], data)
					: false,
			read: async () => {
				const text = await ProcessUtils.output([
					"xsel",
					"--clipboard",
					"--output",
				]);
				return text?.length ? { type: "text", text: text.toString() } : null;
			},
		};
	}
	return null;
};

/** A clipboard over a tool that lists, reads and writes its formats. */
const tools = ({
	types,
	get,
	set,
}: {
	types: () => Promise<Buffer | null>;
	get: (type: string) => Promise<Buffer | null>;
	set: (data: Uint8Array | string, type: string) => Promise<boolean>;
}): Clipboard => ({
	write: (data, type) =>
		set(data, typeof data === "string" ? "text/plain;charset=utf-8" : type),
	read: async () => {
		const offered = ClipboardUtils.types((await types())?.toString() ?? "");
		const fileType = FILE_TYPES.find((type) => offered.includes(type));
		if (fileType) {
			const list = await get(fileType);
			const paths = ClipboardUtils.paths(list?.toString() ?? "");
			if (paths.length) return { type: "files", paths };
		}
		const imageType =
			offered.find((type) => type === "image/png") ??
			offered.find((type) => type.startsWith("image/"));
		if (imageType) {
			const data = await get(imageType);
			if (data?.length) return { type: "image", data: Uint8Array.from(data) };
		}
		// A tool asked for a format the clipboard does not list may still find
		// it as text, so text is tried even when none of its names is offered.
		const textType =
			TEXT_TYPES.find((type) => offered.includes(type)) ?? TEXT_TYPES[0];
		const text = textType ? await get(textType) : null;
		return text?.length ? { type: "text", text: text.toString() } : null;
	},
});

/**
 * Where nothing else can reach the clipboard, the terminal may: OSC 52 asks it
 * to copy text on the app's behalf, which also reaches the local clipboard
 * over SSH. The sequence draws nothing, so it can go out between frames. A
 * terminal that does not speak it ignores it; none lets an app read this way.
 */
const terminal: Clipboard = {
	write: async (data) => {
		if (typeof data !== "string" || !process.stdout.isTTY) return false;
		const encoded = Buffer.from(data).toString("base64");
		process.stdout.write(`\x1b]52;c;${encoded}\x07`);
		return true;
	},
	read: async () => null,
};

/** The clipboards to try, best first. */
const clipboards = (): Clipboard[] => {
	if (process.platform !== "linux") return [native, terminal];
	return [linux(), terminal].filter((clipboard) => clipboard !== null);
};

const write = async (data: Uint8Array | string, type: string) => {
	for (const clipboard of clipboards()) {
		try {
			if (await clipboard.write(data, type)) return;
		} catch (error) {
			console.warn("[ClipboardService] failed to copy", type, error);
		}
	}
	console.warn("[ClipboardService] nothing could copy", type);
};

/**
 * The system clipboard, which the terminal only half gives access to.
 *
 * A paste arrives on stdin as text and nothing else: an image on the clipboard
 * is dropped by the terminal before the program ever sees it. Reading the
 * clipboard directly is the only way to reach one, so it is read here rather
 * than waited for — and every call is guarded, since a machine may have no
 * clipboard to reach at all.
 */
export const ClipboardService = {
	/**
	 * Hands plain text to the clipboard, removing terminal escape sequences.
	 * Nothing to fall back on where the system has no clipboard to write to.
	 */
	copy: async (text: string) => {
		if (!text) return;
		await write(TuiUtils.plain(text), "text/plain");
	},

	/** Hands an encoded image (PNG, JPEG, …) to the clipboard. */
	copyImage: async (data: Uint8Array) => {
		if (!data.length) return;
		await write(
			data,
			await FileTypeUtils.getMime({ data, fallback: "image/png" }),
		);
	},

	/**
	 * What the clipboard is holding: files ahead of an image, and an image ahead
	 * of text. A file copied in Finder carries its icon as an image and its name
	 * as text alongside the file itself, so either alone would attach the wrong
	 * thing; a screenshot copied on macOS likewise carries its file name as text.
	 */
	read: async (): Promise<ClipboardContent> => {
		for (const clipboard of clipboards()) {
			try {
				const content = await clipboard.read();
				if (content) return content;
			} catch (error) {
				console.warn("[ClipboardService] failed to read", error);
			}
		}
		return null;
	},
} as const;
