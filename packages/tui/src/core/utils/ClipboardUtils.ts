import { fileURLToPath } from "node:url";

export const ClipboardUtils = {
	/** The formats a tool lists, one per line. */
	types: (list: string) =>
		list
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean),

	/**
	 * The local paths in a list of copied files: a `text/uri-list` (comments
	 * after `#`) or GNOME's list, which leads with `copy` or `cut`. Remote URIs
	 * have no file to read, so they are left out.
	 */
	paths: (list: string) =>
		list
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter((line) => line.startsWith("file://"))
			.flatMap((uri) => {
				try {
					return [fileURLToPath(uri)];
				} catch {
					return [];
				}
			}),
} as const;
