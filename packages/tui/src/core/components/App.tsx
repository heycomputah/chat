import {
	Box,
	Focus,
	Popover,
	SelectionStore,
	useFocusTarget,
	useMouseLayer,
} from "better-ink-ui";
import { type DOMElement, useApp, useInput, useWindowSize } from "ink";
import { type ReactNode, useEffect, useRef } from "react";
import { usePrepareCode } from "#client/core/hooks/useCode.ts";
import { usePersistedPanels } from "#client/core/hooks/usePersistedPanels.ts";
import { useLayoutStore } from "#client/core/stores/useLayoutStore.ts";
import { useDefaultProject } from "#client/features/chat/hooks/useDefaultProject.ts";
import { useEstimatedTokens } from "#client/features/editor/hooks/useEstimatedTokens.ts";
import { useComposerStore } from "#client/features/editor/stores/useComposerStore.ts";
import { MessageProvider } from "#client/features/message/components/MessageProvider.tsx";
import Console from "#tui/core/components/Console.tsx";
import { ContentFullscreen } from "#tui/core/components/Content.tsx";
import Panel from "#tui/core/components/Panel.tsx";
import StatusText from "#tui/core/components/StatusText.tsx";
import { WidthContext } from "#tui/core/hooks/useWidth.ts";
import {
	focusManager,
	type Page,
	type Panel as PanelName,
	useAppStore,
	useCurrentPage,
} from "#tui/core/stores/useAppStore.ts";
import type { Color } from "#tui/core/utils/ColorTypes.ts";
import ChatConfig from "#tui/features/agent/components/ChatConfig.tsx";
import Chat from "#tui/features/chat/components/Chat.tsx";
import ChatEffects from "#tui/features/chat/components/ChatEffects.tsx";
import ChatList from "#tui/features/chat/components/ChatList.tsx";
import ChatPlan from "#tui/features/chat/components/ChatPlan.tsx";
import ChatSources from "#tui/features/chat/components/ChatSources.tsx";
import Editor from "#tui/features/editor/components/Editor.tsx";
import Find from "#tui/features/find/components/Find.tsx";
import FindScope from "#tui/features/find/components/FindScope.tsx";
import Settings from "#tui/features/settings/components/Settings.tsx";
import { useUpdate } from "#tui/features/update/hooks/useUpdate.ts";
import GitHub from "#tui/features/upload/components/GitHub.tsx";
import Uploads from "#tui/features/upload/components/Uploads.tsx";
import Actions from "#tui/features/user/components/Actions.tsx";
import Memories from "#tui/features/user/components/Memories.tsx";

/** The scope of the whole screen, searched once nothing narrower is. */
const FIND_ROOT = "app";

/** Columns from which the chats and sources open beside the chat rather than below it. */
const SIDEBAR_COLUMNS = 120;

// Halfway between the former chat-list (32) and file-preview (up to 64) widths.
const panelWidth = (columns: number) =>
	Math.min(Math.floor(columns * 0.25), 40);

export default function App() {
	usePrepareCode();
	useDefaultProject();
	usePersistedPanels();

	const { exit } = useApp();
	const rootRef = useRef<DOMElement>(null);
	const { rows, columns } = useWindowSize();

	const page = useCurrentPage();
	// A page takes the mouse over the chat it covers.
	const pageRef = useRef<DOMElement>(null);
	useMouseLayer(pageRef, page !== "chat");
	const statuses = useAppStore((state) => state.statuses);
	const setStatus = useAppStore((state) => state.setStatus);
	const unsetStatus = useAppStore((state) => state.unsetStatus);

	// A release is only announced, never taken on its own: it is the /update
	// command that replaces the binary this is running from.
	const { update } = useUpdate();

	useEffect(() => {
		if (!update.data) return;
		// biome-ignore lint/nursery/useReactCompiler: this effect synchronizes query data to the external app status store.
		setStatus({
			id: "update",
			text: `v${update.data} available - /update`,
			passive: true,
		});
	}, [update.data, setStatus]);

	useInput((input, key) => {
		if (key.ctrl && (input === "c" || input === "d")) {
			// Ctrl+C copies a selection, which whatever holds it sees to.
			if (input === "c" && SelectionStore.holder()) return;
			if (statuses.find((status) => status.id === "quit")) {
				// Unmounted rather than killed, so the host decides what quitting does.
				exit();
			} else {
				setStatus({ id: "quit", text: `enter ctrl+${input} again to quit` });
				setTimeout(() => unsetStatus({ id: "quit" }), 2000);
			}
		}
	});

	const draft = useComposerStore((state) => state.data);
	const { chatTokens, categories, usage } = useEstimatedTokens<Color>({
		draft,
		colors: { low: "primary", moderate: "yellowBright", high: "redBright" },
	});

	const panels = useLayoutStore((state) => state.panels);
	const sidebars = columns >= SIDEBAR_COLUMNS;
	const left = sidebars && panels.chats ? panelWidth(columns) : 0;
	const right = sidebars && panels.sources ? panelWidth(columns) : 0;
	const width = columns - left - right;
	const panelCount = Number(panels.chats) + Number(panels.sources);
	const bottomWidth = Math.floor(columns / Math.max(1, panelCount));

	// Tab steps through what is on the chat, while it can be used.
	const tabKeys =
		page === "chat" && !statuses.some((status) => !status.passive);

	return (
		<Focus.Provider manager={focusManager} tabKeys={tabKeys}>
			<MessageProvider>
				{page !== "chat" && <PageFocus key={page} page={page} />}
				<FindScope
					id={FIND_ROOT}
					label="window"
					region
					ref={rootRef}
					flexDirection="row"
					height={rows}
					backgroundColor="surface"
				>
					{/* Popovers are drawn over the whole window, inside the app's context. */}
					<Popover.Provider>
						{left > 0 && (
							<Box width={left} flexShrink={0} flexDirection="column">
								<AppPanel name="chats">
									<ChatList fill />
								</AppPanel>
							</Box>
						)}
						<WidthContext.Provider value={width}>
							<FindScope
								label="chat"
								region
								segmented
								focus={(focus) =>
									focus === "editor" || focus.startsWith("tool:")
								}
								flexDirection="column"
								width={width}
								flexShrink={0}
								minHeight={0}
							>
								<Chat compaction={chatTokens.data?.compaction} />
								{/* Held to the bottom whatever opens above it. */}
								<Box flexDirection="column" flexShrink={0}>
									<StatusText />
									{!sidebars && panelCount > 0 && (
										<Box height={Math.floor(rows / 2)} flexShrink={0}>
											{panels.chats && (
												<Box width={bottomWidth} flexDirection="column">
													<AppPanel name="chats">
														<ChatList fill />
													</AppPanel>
												</Box>
											)}
											{panels.sources && (
												<Box width={bottomWidth} flexDirection="column">
													<AppPanel name="sources">
														<ChatSources fill width={bottomWidth - 2} />
													</AppPanel>
												</Box>
											)}
										</Box>
									)}
									{page === "chat" && <ChatPlan />}
									{page === "chat" && <ChatEffects />}
									<Box flexDirection="column">
										{/* A page opens over the chat from the top of the editor, as its
								    completions do, rather than pushing the chat up. */}
										{page !== "chat" && (
											<Box
												ref={pageRef}
												position="absolute"
												bottom="100%"
												left={0}
												right={0}
												flexDirection="column"
											>
												{page === "uploads" && <Uploads />}
												{page === "github" && <GitHub />}
												{page === "memories" && <Memories />}
												{page === "actions" && <Actions />}
												{page === "settings" && <Settings />}
												{page === "config" && <ChatConfig />}
											</Box>
										)}
										<Editor
											disabled={
												page !== "chat" ||
												statuses.some((status) => !status.passive)
											}
											usage={usage}
											categories={categories}
										/>
									</Box>
								</Box>
							</FindScope>
						</WidthContext.Provider>
						{right > 0 && (
							<Box width={right} flexShrink={0} flexDirection="column">
								<AppPanel name="sources">
									<ChatSources fill width={right - 2} />
								</AppPanel>
							</Box>
						)}
						{page === "fullscreen" && <ContentFullscreen />}
						{page === "console" && <Console />}
						{/* The keys go to whichever page is up; the fullscreen one has its own bar. */}
						<Find
							targetRef={rootRef}
							root={FIND_ROOT}
							disabled={page !== "chat"}
						/>
					</Popover.Provider>
				</FindScope>
			</MessageProvider>
		</Focus.Provider>
	);
}

/**
 * Holds the focus for the page up, so that nothing on the chat beneath it
 * counts as focused: a page is only ever focused by name, never with Tab.
 */
function PageFocus({ page }: { page: Exclude<Page, "chat"> }) {
	useFocusTarget({ id: page, tabStop: false });
	return null;
}

function AppPanel({
	name,
	children,
}: {
	name: PanelName;
	children: ReactNode;
}) {
	const closePanel = useAppStore((state) => state.closePanel);

	return (
		<FindScope
			label={name}
			region
			focus={(focus) => focus === name}
			flexGrow={1}
			minHeight={0}
		>
			<Panel
				id={name}
				title={name}
				closable
				onClose={() => closePanel(name)}
				flexGrow={1}
				minHeight={0}
				padding={1}
				backgroundColor="interior"
				borderStyle="round"
				border={true}
			>
				{children}
			</Panel>
		</FindScope>
	);
}
