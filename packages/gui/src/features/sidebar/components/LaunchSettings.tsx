import {
	ActionIcon,
	Box,
	Group,
	Paper,
	Stack,
	Text,
	TextInput,
} from "@mantine/core";
import { TrashIcon } from "@phosphor-icons/react";
import { type ChangeEvent, useState } from "react";
import { useLaunchSettings } from "#client/features/settings/hooks/useLaunchSettings.ts";
import type { ProjectLike } from "#core/features/data/types/chat.ts";
import type { zLaunch } from "#core/features/data/types/user.ts";
import { LaunchUtils } from "#core/features/tool/utils/LaunchUtils.ts";
import SaveButton from "#gui/core/components/SaveButton.tsx";
import { ControlUtils } from "#gui/core/utils/ControlUtils.ts";

type LaunchFields = Required<Omit<zLaunch, "id">>;

/** Monospace for what is typed, not the label and description around it. */
const MONOSPACE = {
	input: { fontFamily: "var(--mantine-font-family-monospace)" },
};

const toFields = (launch?: zLaunch): LaunchFields => ({
	name: launch?.name ?? "",
	script: launch?.script ?? "",
	signalTarget: launch?.signalTarget ?? "",
});

/** One launch's fields, saved together; without a launch, adds one. */
function LaunchEditor({
	project,
	launch,
}: {
	project: ProjectLike;
	launch?: zLaunch;
}) {
	// Its own mutations, so only this launch waits on them.
	const { addLaunch, updateLaunch, removeLaunch } = useLaunchSettings({
		project,
	});
	const [fields, setFields] = useState(() => toFields(launch));
	const saved = toFields(launch);
	const next: LaunchFields = {
		name: fields.name.trim(),
		script: fields.script.trim(),
		signalTarget: fields.signalTarget.trim(),
	};
	const targetError = LaunchUtils.patternError(next.signalTarget);
	const dirty =
		next.name !== saved.name ||
		next.script !== saved.script ||
		next.signalTarget !== saved.signalTarget;
	const valid = !!next.script && !targetError;
	const pending =
		addLaunch.isPending || updateLaunch.isPending || removeLaunch.isPending;

	const set =
		(field: keyof LaunchFields) => (event: ChangeEvent<HTMLInputElement>) =>
			setFields((current) => ({ ...current, [field]: event.target.value }));

	const save = () => {
		if (!dirty || !valid) return;
		const value = { ...next, name: next.name || next.script };
		if (launch) {
			updateLaunch.mutate({ project, id: launch.id, launch: value });
		} else {
			addLaunch.mutate(
				{ project, launch: value },
				{ onSuccess: () => setFields(toFields()) },
			);
		}
	};

	return (
		<Paper withBorder p="xs">
			<Stack gap={6}>
				<TextInput
					size="xs"
					label="Name"
					placeholder={next.script || "dev server"}
					value={fields.name}
					onChange={set("name")}
					onKeyDown={ControlUtils.onEnter(save)}
					disabled={pending}
				/>
				<TextInput
					size="xs"
					label="Script"
					description="Runs in the project's folder"
					styles={MONOSPACE}
					placeholder="pnpm dev"
					value={fields.script}
					onChange={set("script")}
					onKeyDown={ControlUtils.onEnter(save)}
					disabled={pending}
				/>
				<TextInput
					size="xs"
					label="Signal target"
					description="A regular expression for the one process signals go to, matched against the command lines the launch runs; empty sends them to all of it"
					styles={MONOSPACE}
					placeholder="flutter_tools\.snapshot run"
					value={fields.signalTarget}
					error={targetError}
					onChange={set("signalTarget")}
					onKeyDown={ControlUtils.onEnter(save)}
					disabled={pending}
				/>
				{(launch || dirty) && (
					<Group gap={4} justify="flex-end">
						{launch && (
							<ActionIcon
								variant="subtle"
								aria-label={`Remove ${launch.name}`}
								onClick={() => removeLaunch.mutate({ project, id: launch.id })}
								loading={removeLaunch.isPending}
								disabled={pending}
							>
								<TrashIcon size={20} />
							</ActionIcon>
						)}
						<SaveButton
							label={launch ? undefined : "Add launch"}
							dirty={dirty && valid}
							loading={addLaunch.isPending || updateLaunch.isPending}
							disabled={pending}
							onClick={save}
						/>
					</Group>
				)}
			</Stack>
		</Paper>
	);
}

/** A project's launches: scripts the app runs, and the agent can control. */
export default function LaunchSettings({ project }: { project: ProjectLike }) {
	const { launches } = useLaunchSettings({ project });

	return (
		<>
			<Box>
				<Text size="sm">Launches</Text>
				<Text size="xs" c="dimmed">
					Scripts to run and keep an eye on, from the sources panel or by the
					agent
				</Text>
			</Box>
			{launches.map((launch) => (
				<LaunchEditor key={launch.id} project={project} launch={launch} />
			))}
			<LaunchEditor key="add" project={project} />
		</>
	);
}
