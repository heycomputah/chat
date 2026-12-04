import type { ReactNode } from "react";
import { create } from "zustand";
import type {
	ContentEdit,
	ContentFormatter,
} from "#tui/core/components/Content.tsx";
import {
	type Focus,
	getFocus,
	getPage,
	useAppStore,
} from "#tui/core/stores/useAppStore.ts";

/** The block drawn over the whole screen, as its `Content` last rendered it. */
interface OpenContent {
	id: string;
	formatter?: ContentFormatter;
	streaming?: boolean;
	findLabel?: string;
	edit?: ContentEdit;
	children?: ReactNode;
}

interface ContentStore {
	/**
	 * The blocks drawn over the whole screen, the last on top: a block opened
	 * from inside an open one goes over it, and closing it shows the one beneath.
	 */
	stack: OpenContent[];
	/** Where the focus goes back to once the last block is closed. */
	returnFocus: Focus;
	/** Draws a block over the whole screen, over any already open, which takes the keys. */
	openContent: (content: OpenContent) => void;
	/** Brings an open block up to date with what its `Content` last rendered. */
	updateContent: (content: OpenContent) => void;
	/** Closes the block on top, and gives the focus back once none is left. */
	closeContent: () => void;
	/** Lets go of every open block, without moving the focus. */
	clearContent: () => void;
}

/** The block drawn on top, which has the keys. */
export const topContent = (state: Pick<ContentStore, "stack">) =>
	state.stack.at(-1) ?? null;

export const useContentStore = create<ContentStore>((set, get) => ({
	stack: [],
	returnFocus: "editor",
	openContent: (content) => {
		const { stack, returnFocus } = get();
		// Opened again from beneath, a block already open is brought back up.
		const rest = stack.filter((open) => open.id !== content.id);
		set({
			stack: [...rest, content],
			// Opened from one already open, the focus goes back to where the first was opened from.
			returnFocus: stack.length ? returnFocus : getFocus(),
		});
		useAppStore.getState().setFocus("fullscreen");
	},
	updateContent: (content) => {
		const { stack } = get();
		const index = stack.findIndex((open) => open.id === content.id);
		const open = stack[index];
		if (
			!open ||
			(open.formatter === content.formatter &&
				open.streaming === content.streaming &&
				open.findLabel === content.findLabel &&
				open.edit === content.edit &&
				open.children === content.children)
		)
			return;
		set({ stack: stack.with(index, content) });
	},
	closeContent: () => {
		const { stack } = get();
		if (!stack.length) return;
		set({ stack: stack.slice(0, -1) });
		if (stack.length > 1) return;
		// Left already, for somewhere the focus was taken to instead.
		if (getPage() === "fullscreen")
			useAppStore.getState().setFocus(get().returnFocus);
	},
	clearContent: () => set({ stack: [] }),
}));
