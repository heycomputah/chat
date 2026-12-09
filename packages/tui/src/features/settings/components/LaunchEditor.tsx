import { Text } from "better-ink-ui";
import { useState } from "react";
import { useLaunchSettings } from "#client/features/settings/hooks/useLaunchSettings.ts";
import type { ProjectLike } from "#core/features/data/types/chat.ts";
import type { zLaunch } from "#core/features/data/types/user.ts";
import { LaunchUtils } from "#core/features/tool/utils/LaunchUtils.ts";
import { useWorkingStatus } from "#tui/core/hooks/useWorkingStatus.ts";
import TextList, {
	type Draft,
} from "#tui/features/settings/components/TextList.tsx";

type Field = keyof Omit<zLaunch, "id">;

/** A name left empty is the script's, so its placeholder is too. */
const FIELDS: { field: Field; label: string; placeholder?: string }[] = [
	{ field: "name", label: "name" },
	{ field: "script", label: "script", placeholder: "pnpm dev" },
	{
		field: "signalTarget",
		label: "signal target",
		placeholder: "regex over its command line; none signals all of it",
	},
];

/**
 * One launch's fields, each written in place and saved on its own, like a
 * provider's keys. An emptied name falls back to the script; a script can't
 * be emptied.
 */
export default function LaunchEditor({
	project,
	id,
	draft,
	setDraft,
}: {
	project: ProjectLike;
	id: string;
	draft: Draft | null;
	setDraft: (draft: Draft | null) => void;
}) {
	const { launches, updateLaunch } = useLaunchSettings({ project });
	useWorkingStatus(updateLaunch);
	/** Why the last signal target written was not saved. */
	const [error, setError] = useState<string | null>(null);

	const launch = launches.find((launch) => launch.id === id);
	if (!launch) return null;

	const save = (field: Field, text: string) => {
		setError(null);
		if (field === "script" && !text) return;
		if (field === "signalTarget") {
			const patternError = LaunchUtils.patternError(text);
			if (patternError) {
				setError(`signal target: ${patternError}`);
				return;
			}
		}
		updateLaunch.mutate({
			project,
			id,
			launch: { [field]: field === "name" ? text || launch.script : text },
		});
	};

	return (
		<TextList
			entries={FIELDS.map(({ field, label }) => ({
				label,
				text: launch[field] ?? "",
			}))}
			draft={draft}
			setDraft={setDraft}
			placeholder={
				(draft?.index != null && FIELDS[draft.index].placeholder) ||
				launch.script
			}
			onEdit={(index, text) => save(FIELDS[index].field, text)}
			before={error && <Text color="redBright">{error}</Text>}
		/>
	);
}
