import {
	ActionIcon,
	Box,
	Group,
	Paper,
	Stack,
	Text,
	TextInput,
	Tooltip,
} from "@mantine/core";
import { TrashIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useLaunchSettings } from "#client/features/settings/hooks/useLaunchSettings.ts";
import type { ProjectLike } from "#core/features/data/types/chat.ts";
import type { zLaunch } from "#core/features/data/types/user.ts";
import { LaunchUtils } from "#core/features/tool/utils/LaunchUtils.ts";
import SaveButton from "#gui/core/components/SaveButton.tsx";
import { ControlUtils } from "#gui/core/utils/ControlUtils.ts";
import { StyleUtils } from "#gui/core/utils/StyleUtils.ts";

function SignalTargetInput({
	value,
	error,
	onChange,
	onEnter,
	placeholder = "signal target, e.g. flutter_tools\\.snapshot run",
	...props
}: {
	value: string;
	error: string | null;
	onChange: (value: string) => void;
	onEnter: () => void;
	placeholder?: string;
	size?: string;
	label?: string;
	styles?: typeof StyleUtils.input;
	disabled?: boolean;
}) {
	return (
		<Tooltip
			label="A regular expression for the one process signals go to, matched against each command line the launch runs; empty sends them to all of it"
			multiline
			w={280}
			position="right"
		>
			<TextInput
				{...props}
				ff="monospace"
				aria-label="Signal target"
				placeholder={placeholder}
				value={value}
				error={error}
				onChange={(e) => onChange(e.target.value)}
				onKeyDown={ControlUtils.onEnter(onEnter)}
			/>
		</Tooltip>
	);
}

function Launch({
	project,
	launch,
}: {
	project: ProjectLike;
	launch: zLaunch;
}) {
	// Its own mutations, so only this launch waits on them.
	const { updateLaunch, removeLaunch } = useLaunchSettings({ project });
	const [name, setName] = useState(launch.name);
	const [script, setScript] = useState(launch.script);
	const [signalTarget, setSignalTarget] = useState(launch.signalTarget ?? "");
	const targetError = LaunchUtils.patternError(signalTarget);
	const dirty =
		(name.trim() && name.trim() !== launch.name) ||
		(script.trim() && script.trim() !== launch.script) ||
		signalTarget.trim() !== (launch.signalTarget ?? "");
	const pending = updateLaunch.isPending || removeLaunch.isPending;

	const save = () => {
		if (!dirty || targetError) return;
		updateLaunch.mutate({
			project,
			id: launch.id,
			launch: {
				name: name.trim() || launch.name,
				script: script.trim() || launch.script,
				signalTarget: signalTarget.trim(),
			},
		});
	};

	return (
		<Paper withBorder p="xs">
			<Stack gap={6}>
				<Group gap={4} wrap="nowrap">
					<TextInput
						flex={1}
						size="xs"
						value={name}
						aria-label="Launch name"
						onChange={(e) => setName(e.target.value)}
						onKeyDown={ControlUtils.onEnter(save)}
						disabled={pending}
					/>
					<SaveButton
						dirty={!!dirty}
						loading={updateLaunch.isPending}
						disabled={pending}
						onClick={save}
					/>
					<ActionIcon
						variant="subtle"
						aria-label={`Remove ${launch.name}`}
						onClick={() => removeLaunch.mutate({ project, id: launch.id })}
						loading={removeLaunch.isPending}
						disabled={pending}
					>
						<TrashIcon size={20} />
					</ActionIcon>
				</Group>
				<TextInput
					size="xs"
					ff="monospace"
					value={script}
					aria-label="Launch script"
					onChange={(e) => setScript(e.target.value)}
					onKeyDown={ControlUtils.onEnter(save)}
					disabled={pending}
				/>
				<SignalTargetInput
					size="xs"
					value={signalTarget}
					error={targetError}
					onChange={setSignalTarget}
					onEnter={save}
					disabled={pending}
				/>
			</Stack>
		</Paper>
	);
}

/** A project's launches: scripts the app runs, and the agent can control. */
export default function LaunchSettings({ project }: { project: ProjectLike }) {
	const { launches, addLaunch } = useLaunchSettings({ project });
	const [name, setName] = useState("");
	const [script, setScript] = useState("");
	const [signalTarget, setSignalTarget] = useState("");
	const targetError = LaunchUtils.patternError(signalTarget);

	const add = () => {
		const value = script.trim();
		if (!value || targetError) return;
		addLaunch.mutate(
			{
				project,
				launch: {
					name: name.trim() || value,
					script: value,
					signalTarget: signalTarget.trim(),
				},
			},
			{
				onSuccess: () => {
					setName("");
					setScript("");
					setSignalTarget("");
				},
			},
		);
	};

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
				<Launch key={launch.id} project={project} launch={launch} />
			))}
			<Stack gap={6}>
				<Tooltip label="Runs in the project's folder" position="right">
					<Stack gap={6}>
						<TextInput
							label="Name"
							styles={StyleUtils.input}
							placeholder="dev server"
							value={name}
							onChange={(e) => setName(e.target.value)}
							onKeyDown={ControlUtils.onEnter(add)}
							disabled={addLaunch.isPending}
						/>
						<TextInput
							label="Script"
							styles={StyleUtils.input}
							ff="monospace"
							placeholder="pnpm dev"
							value={script}
							onChange={(e) => setScript(e.target.value)}
							onKeyDown={ControlUtils.onEnter(add)}
							rightSection={
								<SaveButton
									label="Add launch"
									dirty={!!script.trim()}
									loading={addLaunch.isPending}
									onClick={add}
								/>
							}
							disabled={addLaunch.isPending}
						/>
					</Stack>
				</Tooltip>
				<SignalTargetInput
					label="Signal target"
					placeholder="flutter_tools\.snapshot run"
					styles={StyleUtils.input}
					value={signalTarget}
					error={targetError}
					onChange={setSignalTarget}
					onEnter={add}
					disabled={addLaunch.isPending}
				/>
			</Stack>
		</>
	);
}
