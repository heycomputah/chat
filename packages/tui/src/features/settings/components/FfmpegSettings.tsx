import { useMemo, useState } from "react";
import { SurfaceUtils } from "#client/features/agent/utils/SurfaceUtils.ts";
import type { CompletionGroup } from "#client/features/editor/types/completion.ts";
import { useFfmpeg } from "#client/features/file/hooks/useFfmpeg.ts";
import Completions from "#tui/core/components/Completions.tsx";
import { useWorkingStatus } from "#tui/core/hooks/useWorkingStatus.ts";
import ConfigItemText, {
	type ConfigItem,
} from "#tui/features/agent/components/ConfigItem.tsx";

/**
 * The ffmpeg media is converted with for models that can't read it: whether
 * the machine has one, the WebAssembly one used where it does not, and
 * installing it.
 */
export default function FfmpegSettings() {
	const { ffmpegStatus, recheckFfmpeg, installFfmpeg, installProgress } =
		useFfmpeg();
	const [selected, setSelected] = useState(0);

	useWorkingStatus(ffmpegStatus, recheckFfmpeg, installFfmpeg);

	const groups = useMemo((): CompletionGroup<ConfigItem>[] => {
		const report = recheckFfmpeg.data ?? ffmpegStatus.data;
		const problems = [
			report?.error,
			installFfmpeg.data,
			installFfmpeg.error?.message,
		].filter((message): message is string => !!message);

		return [
			{
				name: "Requirements",
				items: [
					...(report?.requirements ?? []).map((requirement) => ({
						name: requirement.label,
						value: requirement.key,
						found: requirement.found,
						detail: requirement.detail,
					})),
					...problems.map((message, index) => ({
						name: "unavailable",
						value: `error:${index}`,
						found: false,
						error: message,
					})),
				],
			},
			{
				name: "Install",
				items: [
					...(report?.install
						? [
								{
									name: `install ${report.install}`,
									value: "install",
									found: false,
									detail: installProgress
										? SurfaceUtils.progress(installProgress)
										: installFfmpeg.isPending
											? "installing…"
											: "enter to install",
									disabled: installFfmpeg.isPending,
									onSelect: () => installFfmpeg.mutate(),
								},
							]
						: []),
					...(report?.note
						? [
								{
									name: "note",
									value: "note",
									found: true,
									detail: report.note,
								},
							]
						: []),
				],
			},
		];
	}, [ffmpegStatus.data, recheckFfmpeg.data, installFfmpeg, installProgress]);

	return (
		<Completions<CompletionGroup<ConfigItem>, ConfigItem>
			groups={groups}
			selected={selected}
			setSelected={setSelected}
			selectFirstOnChange={false}
			renderItem={({ item }) => <ConfigItemText item={item} />}
			bindings={{
				primary: {
					name: "select",
					run: (item) => item.onSelect?.(),
					when: (item) => !!item.onSelect && !item.disabled,
				},
				refresh: { run: () => recheckFfmpeg.mutate() },
			}}
			actions={["back"]}
		/>
	);
}
