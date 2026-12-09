import { useState } from "react";
import type { CompletionGroup } from "#client/features/editor/types/completion.ts";
import { useLaunchSettings } from "#client/features/settings/hooks/useLaunchSettings.ts";
import type { ProjectLike } from "#core/features/data/types/chat.ts";
import { usePanel } from "#tui/core/components/Panel.tsx";
import { usePage } from "#tui/core/hooks/usePage.ts";
import { useWorkingStatus } from "#tui/core/hooks/useWorkingStatus.ts";
import Details, {
	type DetailsItem,
} from "#tui/features/settings/components/Details.tsx";
import LaunchEditor from "#tui/features/settings/components/LaunchEditor.tsx";

/** The route of the launch not added yet. */
const NEW = "\0new";

/** A project's launches, each opened on a page of its own to edit. */
export default function LaunchSettings({
	project,
	launch,
	onBack,
}: {
	project: ProjectLike;
	/** The launch to open on. */
	launch?: string;
	onBack: () => void;
}) {
	const { launches, addLaunch, updateLaunch, removeLaunch } = useLaunchSettings(
		{ project },
	);
	useWorkingStatus(addLaunch, updateLaunch, removeLaunch);

	const [editing, setEditing] = useState<string | null>(launch ?? null);
	// Kept here, so coming back from a launch lands on it.
	const [selected, setSelected] = useState(() =>
		Math.max(
			0,
			launches.findIndex(({ id }) => id === launch),
		),
	);
	const open = launches.find((launch) => launch.id === editing) ?? null;
	const isEditing = editing === NEW || !!open;

	// A launch's page handles its own way back.
	const { focused } = usePanel();
	usePage({
		active: focused && !isEditing,
		onBack: () => {
			onBack();
			return false;
		},
	});

	if (isEditing) {
		return (
			<LaunchEditor
				key={editing}
				launch={open}
				onSave={(launch) =>
					open
						? updateLaunch.mutate({ project, id: open.id, launch })
						: addLaunch.mutate({ project, launch })
				}
				onRemove={
					open ? () => removeLaunch.mutate({ project, id: open.id }) : undefined
				}
				onClose={() => setEditing(null)}
			/>
		);
	}

	const groups: CompletionGroup<DetailsItem>[] = [
		{
			name: "launches",
			items: launches.map((launch) => ({
				name: launch.name,
				value: launch.id,
				state: launch.script,
				route: launch.id,
			})),
		},
		{ items: [{ name: "add", value: NEW, state: "", route: NEW }] },
	];

	return (
		<Details
			groups={groups}
			selected={selected}
			setSelected={setSelected}
			onOpen={setEditing}
		/>
	);
}
