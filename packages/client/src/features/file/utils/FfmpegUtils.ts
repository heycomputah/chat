import type { FfmpegStatus } from "@computah/files";
import type { SurfaceReport } from "#client/features/agent/utils/SurfaceUtils.ts";

const SOURCES: Record<string, string> = {
	computah: "installed by Computah",
	system: "on this computer",
	env: "FFMPEG_PATH",
	option: "configured",
	cdn: "fetched when first needed",
};

const describe = ({ version, source, path }: FfmpegStatus) =>
	[version, source && (SOURCES[source] ?? source), path]
		.filter(Boolean)
		.join(" · ");

export const FfmpegUtils = {
	/**
	 * ffmpeg's status as both UIs show it, in the shape of a surface's: the
	 * machine's own where the runtime can have one, and the WebAssembly one
	 * media is converted with where it has none.
	 */
	report: ({
		native,
		active,
	}: {
		/** The machine's ffmpeg, where the runtime can run one. */
		native?: FfmpegStatus;
		/** What conversions run on now. */
		active: FfmpegStatus;
	}): SurfaceReport => {
		const wasm = {
			key: "wasm",
			label: "WebAssembly",
			found: active.available,
			optional: true,
			detail: active.available
				? `${describe(active)} · slower, and limited to what fits in memory`
				: (active.error ?? "unavailable"),
		};

		if (!native) {
			return {
				available: active.available,
				...(active.error ? { error: active.error } : {}),
				requirements: [wasm],
				permissions: [],
				note: "The desktop app and the CLI can use a faster FFmpeg installed on this computer.",
			};
		}

		const installable = !native.available && native.installable;
		return {
			available: native.available || active.available,
			...(!native.available && !active.available && active.error
				? { error: active.error }
				: {}),
			requirements: [
				{
					key: "native",
					label: "FFmpeg",
					found: native.available,
					// Media still converts without it, only slower.
					optional: active.available,
					detail: native.available
						? describe(native) || "found"
						: installable
							? "not found · can be installed"
							: (native.error ?? "not found"),
				},
				...(native.available ? [] : [wasm]),
			],
			permissions: [],
			...(installable ? { install: "FFmpeg" } : {}),
		};
	},

	/** `native 9.0.2`, `WebAssembly`, or `unavailable`: for a one-line summary. */
	summary: (report: SurfaceReport | undefined) => {
		if (!report) return undefined;
		const native = report.requirements.find(({ key }) => key === "native");
		if (native?.found) return `native ${native.detail.split(" · ")[0]}`;
		return report.available ? "WebAssembly" : "unavailable";
	},
} as const;
