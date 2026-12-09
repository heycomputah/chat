import { Text } from "better-ink-ui";
import chalk from "chalk";
import { useState } from "react";
import type { CompletionGroup } from "#client/features/editor/types/completion.ts";
import type { zLaunch } from "#core/features/data/types/user.ts";
import { LaunchUtils } from "#core/features/tool/utils/LaunchUtils.ts";
import { usePanel } from "#tui/core/components/Panel.tsx";
import { usePage } from "#tui/core/hooks/usePage.ts";
import Details, {
	type DetailsItem,
} from "#tui/features/settings/components/Details.tsx";
import TextList, {
	type Draft,
} from "#tui/features/settings/components/TextList.tsx";

export type LaunchFields = Required<Omit<zLaunch, "id">>;
type Field = keyof LaunchFields;

const FIELDS: { field: Field; name: string; placeholder: string }[] = [
	{ field: "name", name: "name", placeholder: "dev server" },
	{ field: "script", name: "script", placeholder: "pnpm dev" },
	{
		field: "signalTarget",
		name: "signal target",
		placeholder: "flutter_tools\\.snapshot run",
	},
];

/**
 * One launch — its name, script, and the process its signals go to — like a
 * launch's card in the app's project settings. Its fields are a draft until
 * saved; without a launch, saving adds one.
 */
export default function LaunchEditor({
	launch,
	onSave,
	onRemove,
	onClose,
}: {
	launch: zLaunch | null;
	onSave: (fields: LaunchFields) => void;
	onRemove?: () => void;
	onClose: () => void;
}) {
	const saved: LaunchFields = {
		name: launch?.name ?? "",
		script: launch?.script ?? "",
		signalTarget: launch?.signalTarget ?? "",
	};
	const [fields, setFields] = useState(saved);
	const [route, setRoute] = useState<Field | null>(null);
	const [draft, setDraft] = useState<Draft | null>(null);
	const [selected, setSelected] = useState(0);
	/** Set by leaving with unsaved edits, which leaving again discards. */
	const [leaving, setLeaving] = useState(false);

	const dirty = FIELDS.some(({ field }) => fields[field] !== saved[field]);
	const targetError = LaunchUtils.patternError(fields.signalTarget);
	const problem = !fields.script
		? "a launch needs a script"
		: targetError
			? `signal target: ${targetError}`
			: null;

	const { focused } = usePanel();
	usePage({
		active: focused,
		onBack: () => {
			if (draft) setDraft(null);
			else if (route) setRoute(null);
			else if (dirty && !leaving) setLeaving(true);
			else onClose();
			return false;
		},
	});

	const commit = () => {
		setLeaving(false);
		setSelected(() => 0);
		onSave({ ...fields, name: fields.name || fields.script });
		if (!launch) onClose();
	};

	if (route) {
		const { name, placeholder } = FIELDS.find(
			({ field }) => field === route,
		) as (typeof FIELDS)[number];
		return (
			<TextList
				entries={[{ label: name, text: fields[route] }]}
				draft={draft}
				setDraft={setDraft}
				placeholder={placeholder}
				onEdit={(_, text) => {
					setFields((current) => ({ ...current, [route]: text }));
					setLeaving(false);
				}}
			/>
		);
	}

	const groups: CompletionGroup<DetailsItem>[] = [
		{
			name: "launch",
			items: FIELDS.map(({ field, name }) => ({
				name,
				value: field,
				state:
					fields[field] ||
					(field === "name" && fields.script ? fields.script : undefined),
				route: field,
			})),
		},
	];

	return (
		<Details
			groups={groups}
			selected={selected}
			setSelected={setSelected}
			onOpen={(field) => setRoute(field as Field)}
			save={
				dirty && !problem
					? { label: launch ? undefined : "adds the launch", run: commit }
					: undefined
			}
			remove={
				launch && onRemove
					? {
							name: "remove",
							label: `remove "${launch.name}"?`,
							run: () => {
								onRemove();
								onClose();
							},
						}
					: undefined
			}
			after={
				leaving ? (
					<Text color="textSubtle">{chalk.bold("esc again")} back</Text>
				) : dirty && problem ? (
					<Text color="redBright">{problem}</Text>
				) : (
					<Text color="textSubtle">
						signal target: the one process signals go to, by a regular
						expression over its command line; none sends them to all of it
					</Text>
				)
			}
		/>
	);
}
