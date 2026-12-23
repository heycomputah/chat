import { Text, type TextareaCompletion } from "better-ink-ui";
import type {
	CompletionGroup,
	CompletionItem,
} from "#client/features/editor/types/completion.ts";
import Completions from "#tui/core/components/Completions.tsx";

type ShellCompletionItem = CompletionItem & { detail?: string };

/**
 * The completions Tab found for a command run with `!`, while there is more
 * than one to take: listed like every other completion over the editor.
 */
export default function ShellCompletions({
	completion,
}: {
	completion: TextareaCompletion;
}) {
	const { menu, accept, dismiss } = completion;
	if (!menu) return null;

	const items: ShellCompletionItem[] = menu.items.map((item, index) => ({
		name: item.label ?? item.value,
		value: String(index),
		detail: item.detail,
	}));

	return (
		<Completions<CompletionGroup<ShellCompletionItem>, ShellCompletionItem>
			groups={[{ items }]}
			renderItem={({ item }) => (
				<>
					<Text>{item.name}</Text>
					{item.detail && <Text color="textSubtle">{item.detail}</Text>}
				</>
			)}
			onInput={({ item, key }) => {
				if (key.escape) {
					dismiss();
					return false;
				}
				// A directory taken goes on to list what is in it.
				if (item && ((key.tab && !key.shift) || key.return)) {
					accept(Number(item.value));
					return false;
				}
			}}
			actions={[
				{ key: "tab", name: "fill" },
				"select",
				{ key: "esc", name: "close", onClick: dismiss },
			]}
		/>
	);
}
