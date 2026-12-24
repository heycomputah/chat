import type { EditorState } from "@tiptap/pm/state";
import { PluginKey } from "@tiptap/pm/state";
import { type Editor, Extension, type Range } from "@tiptap/react";
import { Suggestion } from "@tiptap/suggestion";
import { useContext, useMemo } from "react";
import { ClientContext } from "#client/client.ts";
import type {
	CompletionGroup,
	CompletionItem,
} from "#client/features/editor/types/completion.ts";
import {
	ShellCompletionService,
	type ShellCompletions,
} from "#client/features/shell/services/ShellCompletionService.ts";
import {
	type ShellCompletion,
	ShellCompletionUtils,
} from "#client/features/shell/utils/ShellCompletionUtils.ts";
import { renderCompletions } from "#gui/features/editor/components/Completions.tsx";
import { NodeUtils } from "#gui/features/editor/utils/NodeUtils.ts";

interface ShellCompletionItem extends CompletionItem {
	completion: ShellCompletion;
}

type Complete = (
	args: Pick<
		Parameters<typeof ShellCompletionService.completeEditor>[0],
		"text" | "offset" | "reason"
	>,
) => Promise<ShellCompletions | null>;

interface ShellCompletionOptions {
	complete: Complete;
}

const pluginKey = new PluginKey("shellCompletion");

/** The completions at the cursor, and where in the document they go. */
const read = async ({
	state,
	complete,
	reason,
}: {
	state: EditorState;
	complete: Complete;
	reason: "complete" | "refine";
}) => {
	const { $from } = state.selection;
	const text = state.doc.textBetween(0, $from.pos, "\n", "\uFFFC");
	const completions = await complete({
		text,
		offset: text.length,
		reason,
	}).catch((error) => {
		console.warn("[useShellCompletion] couldn't complete", error);
		return null;
	});
	if (!completions?.items.length) return null;

	// A word quoted over several lines is in more than one block, and left be.
	const length = text.length - completions.start;
	if (length > $from.parentOffset) return null;
	const range: Range = { from: $from.pos - length, to: $from.pos };
	return { range, typed: text.slice(completions.start), ...completions };
};

/**
 * Tab in a command run with `!`, as a shell has it: writes in the one
 * completion there is, or as much as they all share and lists them. The list
 * is narrowed as the word is written on, and closes once the cursor leaves it.
 */
const ShellCompletionExtension = Extension.create({
	name: "shellCompletion",
	// Ahead of what else Tab does, such as indenting a list.
	priority: 1000,
	addOptions(): ShellCompletionOptions {
		return { complete: async () => null };
	},
	addStorage() {
		return {
			/** Where the word the list is open on starts, while it is. */
			from: null as number | null,
		};
	},
	addKeyboardShortcuts() {
		const { complete } = this.options as ShellCompletionOptions;

		const run = async (editor: Editor) => {
			const { state } = editor;
			const found = await read({ state, complete, reason: "complete" });
			// Typed on, or moved, since it was asked for.
			if (
				!found ||
				editor.isDestroyed ||
				!editor.state.doc.eq(state.doc) ||
				!editor.state.selection.eq(state.selection)
			)
				return;

			const { range, items, typed } = found;
			const [only] = items;
			if (only && items.length === 1) {
				write({ editor, range, text: only.value + only.suffix });
				return;
			}

			this.storage.from = range.from;
			const shared = ShellCompletionUtils.sharedStart(
				items.map((item) => item.value),
			);
			// Written even when nothing is added, for the list to be opened.
			write({
				editor,
				range,
				text: shared.length > typed.length ? shared : typed,
			});
		};

		return {
			Tab: ({ editor }) => {
				if (!NodeUtils.isShell(editor.state.doc)) return false;
				// The list open takes it, to fill in what is chosen.
				if (pluginKey.getState(editor.state)?.active) return false;
				if (editor.state.selection.empty) void run(editor);
				return true;
			},
		};
	},
	addProseMirrorPlugins() {
		const { storage } = this;
		const { complete } = this.options as ShellCompletionOptions;
		const render = renderCompletions<
			CompletionGroup<ShellCompletionItem>,
			ShellCompletionItem
		>({ renderEmpty: () => "No matches" });

		return [
			Suggestion<CompletionGroup<ShellCompletionItem>, ShellCompletionItem>({
				editor: this.editor,
				pluginKey,
				placement: "top-start",
				findSuggestionMatch: ({ $position }) => {
					const { from } = storage;
					if (from === null || !NodeUtils.isShell($position.doc)) return null;
					if (from < $position.start() || from > $position.pos) return null;
					const text = $position.doc.textBetween(
						from,
						$position.pos,
						undefined,
						"\uFFFC",
					);
					return { range: { from, to: $position.pos }, query: text, text };
				},
				// Only Tab opens it, which it does again after Escape.
				shouldResetDismissed: () => true,
				items: async ({ editor }) => {
					const { state } = editor;
					const found = await read({ state, complete, reason: "refine" });
					if (!editor.state.doc.eq(state.doc)) return [];
					// Nothing left of it, or a word of its own begun.
					if (!found || found.range.from !== storage.from) {
						storage.from = null;
						editor.view.dispatch(editor.state.tr);
						return [];
					}
					const items = found.items.map((completion, index) => ({
						name: completion.label,
						value: String(index),
						completion,
					}));
					return [{ items }];
				},
				command: ({ editor, range, props: { completion } }) => {
					// A directory taken goes on to list what is in it.
					if (!completion.isPartial) storage.from = null;
					write({ editor, range, text: completion.value + completion.suffix });
				},
				render: () => {
					const renderer = render();
					return {
						...renderer,
						onExit: (props) => {
							storage.from = null;
							renderer.onExit?.(props);
						},
					};
				},
			}),
		];
	},
});

/** Replace `range` with text exactly as it is, the cursor after it. */
function write({
	editor,
	range,
	text,
}: {
	editor: Editor;
	range: Range;
	text: string;
}) {
	const { tr } = editor.state;
	if (text) tr.insertText(text, range.from, range.to);
	editor.view.dispatch(tr.scrollIntoView());
	editor.view.focus();
}

export const useShellCompletion = () => {
	const client = useContext(ClientContext);
	return useMemo(
		() =>
			ShellCompletionExtension.configure({
				complete: (args) =>
					ShellCompletionService.completeEditor({ client, ...args }),
			} satisfies ShellCompletionOptions),
		[client],
	);
};
