import { Box, Text, useMouseInput } from "better-ink-ui";
import { useInput } from "ink";
import Spinner from "ink-spinner";
import { useEffect, useState } from "react";
import { useChatList } from "#client/features/chat/hooks/useChatList.ts";
import { useChatStatuses } from "#client/features/chat/hooks/useChatStatuses.ts";
import { ChatService } from "#client/features/chat/services/ChatService.ts";
import { useChatStore } from "#client/features/chat/stores/useChatStore.ts";
import Completions from "#tui/core/components/Completions.tsx";
import { usePanel } from "#tui/core/components/Panel.tsx";
import { usePage } from "#tui/core/hooks/usePage.ts";
import { useSentinel } from "#tui/core/hooks/useSentinel.ts";
import { useWorkingStatus } from "#tui/core/hooks/useWorkingStatus.ts";
import {
	type EditRequest,
	takeRequest,
	useAppStore,
} from "#tui/core/stores/useAppStore.ts";
import ProjectList, {
	NO_PROJECT,
} from "#tui/features/chat/components/ProjectList.tsx";
import TextList, {
	type Draft,
} from "#tui/features/settings/components/TextList.tsx";

/**
 * The project the chats below are listed for, between arrows that step to the
 * one before and after it; a press on its name opens the full list.
 */
function ProjectSwitcher({
	title,
	onCycle,
	onOpen,
}: {
	title: string;
	onCycle: (direction: 1 | -1) => void;
	onOpen: () => void;
}) {
	const { focused } = usePanel();

	const [hovered, setHovered] = useState<number | null>(null);
	const { mouseRef } = useMouseInput({
		onClick: ({ index }) => {
			if (index === 1) onOpen();
			else onCycle(index === 0 ? -1 : 1);
		},
		onHoverStart: ({ index }) => setHovered(index),
		onHoverEnd: ({ index }) =>
			setHovered((current) => (current === index ? null : current)),
	});

	return (
		<Box gap={1} marginBottom={1} flexShrink={0}>
			<Box ref={(element) => mouseRef(element, 0)} flexShrink={0}>
				<Text color="textSubtle" dimColor={hovered === 0}>
					◂
				</Text>
			</Box>
			<Box ref={(element) => mouseRef(element, 1)} flexShrink={1} minWidth={0}>
				<Text
					bold
					wrap="truncate-end"
					color={focused ? "primary" : undefined}
					dimColor={hovered === 1}
				>
					{title}
				</Text>
			</Box>
			<Box ref={(element) => mouseRef(element, 2)} flexShrink={0}>
				<Text color="textSubtle" dimColor={hovered === 2}>
					▸
				</Text>
			</Box>
		</Box>
	);
}

type ChatEditRequest = Extract<EditRequest, { type: "chat" }>;

export default function ChatList({
	fill = false,
}: {
	/** Drawn as a sidebar, taking the full height it is given. */
	fill?: boolean;
}) {
	const { projects, deleteChat, renameChat } = useChatList();
	useWorkingStatus(projects, deleteChat, renameChat);

	const project = useChatStore((state) => state.active.project);
	const projectList =
		projects.data?.pages.flatMap((page) => page.projects) ?? [];
	const chats =
		projects.data?.pages.flatMap((page) =>
			project
				? page.projects
						.filter((other) => project.id === other.id)
						.flatMap((other) => other.chats)
				: page.chats,
		) ?? [];

	const statuses = useChatStatuses(chats);

	// Older chats are appended below the list, so reaching the bottom is what
	// asks for the next page.
	const fetchOlder = useSentinel(projects);

	// The projects open in place of the chats, from the switcher above them.
	const picking = useAppStore((state) => state.pickingProject);
	const setPicking = useAppStore((state) => state.setPickingProject);

	// A chat opened with `edit` is renamed in place of the list, as is one
	// asked for from elsewhere: on opening, or while open.
	const [editing, setEditing] = useState<ChatEditRequest | null>(() => {
		const request = takeRequest("chat", false);
		return request?.type === "chat" ? request : null;
	});
	const [draft, setDraft] = useState<Draft | null>(() =>
		editing ? { index: 0, text: editing.title } : null,
	);
	const edit = (chat: { id: string; title?: string | null }) => {
		setEditing({ type: "chat", id: chat.id, title: chat.title ?? "" });
		setDraft({ index: 0, text: chat.title ?? "" });
	};
	useEffect(() => {
		takeRequest("chat");
		return useAppStore.subscribe(({ editRequest }) => {
			if (editRequest?.type !== "chat") return;
			setEditing(editRequest);
			setDraft({ index: 0, text: editRequest.title });
			takeRequest("chat");
		});
	}, []);

	const { focused } = usePanel();
	const closePanel = useAppStore((state) => state.closePanel);
	const { setPage } = usePage({
		active: focused && !picking,
		onBack: () => {
			if (draft) setDraft(null);
			else if (editing) setEditing(null);
			else closePanel("chats");
			return false;
		},
	});

	const cycle = (direction: 1 | -1) =>
		ChatService.cycleProject(projectList, direction);

	useInput(
		(input, key) => {
			if (key.leftArrow) cycle(-1);
			if (key.rightArrow) cycle(1);
			if (input === "p" && !key.ctrl && !key.meta) setPicking(true);
		},
		{ isActive: focused && !picking && !editing },
	);

	if (picking) {
		return <ProjectList fill={fill} onClose={() => setPicking(false)} />;
	}

	if (editing) {
		return (
			<TextList
				entries={[{ label: "title", text: editing.title }]}
				draft={draft}
				setDraft={setDraft}
				placeholder="Untitled"
				onEdit={(_, title) => {
					if (title) renameChat.mutate({ chat: { id: editing.id }, title });
					setEditing(null);
				}}
			/>
		);
	}

	return (
		<Completions
			// Another project's chats are scrolled from their top.
			key={project?.id ?? ""}
			fill={fill}
			itemProps={
				fill ? { flexGrow: 1, minWidth: 0, wrap: "truncate-end" } : undefined
			}
			before={
				<ProjectSwitcher
					title={project ? project.title || "Untitled" : NO_PROJECT}
					onCycle={cycle}
					onOpen={() => setPicking(true)}
				/>
			}
			groups={[
				{
					items: chats.map((chat) => ({
						name: chat.title || "Untitled",
						value: chat.id,
					})),
				},
			]}
			renderItem={({ item }) => {
				const status = statuses[item.value];
				return (
					<>
						{status && (
							// Kept whole, or a long title squeezes it into the gap.
							<Box flexShrink={0}>
								{status === "generating" ? (
									<Text color="primary">
										<Spinner type="circleQuarters" />
									</Text>
								) : status === "waiting" ? (
									<Text color="yellowBright">‖</Text>
								) : (
									<Text color="primary">●</Text>
								)}
							</Box>
						)}
						<Text wrap="truncate-end">{item.name}</Text>
					</>
				);
			}}
			bindings={{
				primary: {
					name: "open",
					run: (item) => {
						ChatService.setChat({ id: item.value });
						setPage("chat");
					},
				},
				// Straight to writing its title, the one thing a chat has to edit.
				edit: {
					run: (item) => {
						const chat = chats.find((chat) => chat.id === item.value);
						if (chat) edit(chat);
					},
				},
				create: {
					name: "new chat",
					run: () => {
						ChatService.newChat(project ?? null);
						setPage("chat");
					},
				},
				remove: {
					name: "delete",
					run: (item) => {
						const chat = chats.find((chat) => chat.id === item.value);
						if (chat) deleteChat.mutate({ chat });
					},
				},
			}}
			renderEmpty={() => "nothing here yet"}
			actions={[
				{ key: "←→", name: "project", when: projectList.length > 0 },
				{ key: "p", name: "projects", onClick: () => setPicking(true) },
				"back",
			]}
			selectFirstOnChange={false}
			onReachBottom={project ? undefined : fetchOlder}
		/>
	);
}
