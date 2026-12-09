import { useLaunchSettings } from "#client/features/settings/hooks/useLaunchSettings.ts";
import type { ProjectLike } from "#core/features/data/types/chat.ts";
import { useWorkingStatus } from "#tui/core/hooks/useWorkingStatus.ts";
import TextList, {
	type Draft,
} from "#tui/features/settings/components/TextList.tsx";

/**
 * A project's launches, each listed by its script and opened with Enter to
 * edit the rest. A new one is written as its script, which names it too.
 */
export default function LaunchSettings({
	project,
	draft,
	setDraft,
	onOpen,
}: {
	project: ProjectLike;
	draft: Draft | null;
	setDraft: (draft: Draft | null) => void;
	onOpen: (id: string) => void;
}) {
	const { launches, addLaunch, updateLaunch, removeLaunch } = useLaunchSettings(
		{ project },
	);
	useWorkingStatus(addLaunch, updateLaunch, removeLaunch);

	return (
		<TextList
			entries={launches.map(({ name, script, signalTarget }) => ({
				text: script,
				detail: [
					name !== script ? name : undefined,
					signalTarget ? `signals ${signalTarget}` : undefined,
				]
					.filter(Boolean)
					.join(" · "),
			}))}
			draft={draft}
			setDraft={setDraft}
			placeholder="script (e.g. pnpm dev)"
			onAdd={(script) =>
				addLaunch.mutate({ project, launch: { name: script, script } })
			}
			onEdit={(index, script) =>
				updateLaunch.mutate({
					project,
					id: launches[index].id,
					launch: { script },
				})
			}
			// Enter opens the launch's other fields, so the script is written with `e`.
			onSelect={(index) => onOpen(launches[index].id)}
			selectName="open"
			onRemove={(index) =>
				removeLaunch.mutate({ project, id: launches[index].id })
			}
		/>
	);
}
