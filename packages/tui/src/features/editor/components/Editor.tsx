import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import {
	Box,
	Textarea,
	type TextareaCompleter,
	type TextareaHandle,
	TextareaUtils,
	useMouseLayer,
	useTextareaCompletion,
	useTextareaHistory,
} from "better-ink-ui";
import { type DOMElement, type Key, useInput } from "ink";
import { useContext, useEffect, useMemo, useRef } from "react";
import { ClientContext } from "#client/client.ts";
import { ThemeContext } from "#client/core/components/ThemeContext.tsx";
import { AgentStreamService } from "#client/core/services/StreamService.ts";
import { useConfig } from "#client/features/agent/hooks/useConfig.ts";
import { useStreamStore } from "#client/features/agent/stores/useStreamStore.ts";
import { useMessaging } from "#client/features/chat/hooks/useMessaging.ts";
import { useChatStore } from "#client/features/chat/stores/useChatStore.ts";
import { useDisabled } from "#client/features/editor/hooks/useDisabled.ts";
import type {
	Categories,
	Usage,
} from "#client/features/editor/hooks/useEstimatedTokens.ts";
import { usePendingAttachments } from "#client/features/editor/hooks/usePendingAttachments.ts";
import { useSendHistory } from "#client/features/editor/hooks/useSendHistory.ts";
import { AttachmentService } from "#client/features/editor/services/AttachmentService.ts";
import { ComposerService } from "#client/features/editor/services/ComposerService.ts";
import { SendHistoryService } from "#client/features/editor/services/SendHistoryService.ts";
import { useAtomStore } from "#client/features/editor/stores/useAtomStore.ts";
import { useCompletionStore } from "#client/features/editor/stores/useCompletionStore.ts";
import { useEditorPartStore } from "#client/features/editor/stores/useEditorPartStore.ts";
import { AtomUtils } from "#client/features/editor/utils/AtomUtils.ts";
import { EditorNodeUtils } from "#client/features/editor/utils/EditorNodeUtils.ts";
import { PasteUtils } from "#client/features/editor/utils/PasteUtils.ts";
import { useMessages } from "#client/features/message/hooks/useMessages.ts";
import { useMessageStore } from "#client/features/message/stores/useMessageStore.ts";
import { useShellCommand } from "#client/features/shell/hooks/useShellCommand.ts";
import { ShellCompletionService } from "#client/features/shell/services/ShellCompletionService.ts";
import { ShellCommandUtils } from "#client/features/shell/utils/ShellCommandUtils.ts";
import { useUploads } from "#client/features/upload/hooks/useUploads.ts";
import { FileTypeUtils } from "#core/features/file/utils/FileTypeUtils.ts";
import { PathUtils } from "#core/features/file/utils/PathUtils.ts";
import Panel from "#tui/core/components/Panel.tsx";
import { useWidth } from "#tui/core/hooks/useWidth.ts";
import { useWorkingStatus } from "#tui/core/hooks/useWorkingStatus.ts";
import { ClipboardService } from "#tui/core/services/ClipboardService.ts";
import {
	getFocus,
	useAppStore,
	useFocus,
} from "#tui/core/stores/useAppStore.ts";
import type { Color } from "#tui/core/utils/ColorTypes.ts";
import Attachments from "#tui/features/editor/components/Attachments.tsx";
import Commands from "#tui/features/editor/components/Commands.tsx";
import EditorFooter from "#tui/features/editor/components/EditorFooter.tsx";
import Shell from "#tui/features/editor/components/Shell.tsx";
import ShellCompletions from "#tui/features/editor/components/ShellCompletions.tsx";
import { useCodeHighlight } from "#tui/features/editor/hooks/useCodeHighlight.ts";
import { useEditorStore } from "#tui/features/editor/stores/useEditorStore.ts";
import { EditorUtils } from "#tui/features/editor/utils/EditorUtils.ts";
import { FilePasteUtils } from "#tui/features/editor/utils/FilePasteUtils.ts";
import {
	MarkdownUtils,
	type MarkdownWrite,
} from "#tui/features/editor/utils/MarkdownUtils.ts";

export default function Editor({
	disabled: _disabled,
	usage,
	categories,
}: {
	disabled: boolean;
	usage: Usage<Color>;
	categories: Categories;
}) {
	const client = useContext(ClientContext);

	const { colorScheme } = useContext(ThemeContext);
	const columns = useWidth();

	const focus = useFocus();
	const nextFeedbackId = useMessageStore((s) => s.nextFeedbackId);
	const { disabled } = useDisabled({
		disabled: _disabled || focus !== "editor",
	});
	// Completions and shell output take the mouse over the chat they cover.
	const overlayRef = useRef<DOMElement>(null);
	useMouseLayer(overlayRef, !disabled);
	// Feedback that turns up, live or by opening a chat that has some waiting,
	// takes the focus from the editor so it can be answered right away — but
	// not from a page or a panel the reader is busy in.
	const previousFeedbackId = useRef<string | undefined>(undefined);
	useEffect(() => {
		if (nextFeedbackId && nextFeedbackId !== previousFeedbackId.current) {
			const { setFocus } = useAppStore.getState();
			const current = getFocus();
			if (current === "editor" || current.startsWith("tool:"))
				setFocus(`tool:${nextFeedbackId}`);
		}
		previousFeedbackId.current = nextFeedbackId;
	}, [nextFeedbackId]);
	const { config, status } = useConfig();
	const { sendMessage } = useMessaging();
	const { messages } = useMessages();
	const chatId = useChatStore((state) => state.active.chatId);
	const stream = useStreamStore((state) =>
		chatId ? state.chatAgentStreams.get(chatId) : undefined,
	);
	const { upload } = useUploads();
	useWorkingStatus(messages, sendMessage, upload);

	const content = useEditorStore((state) => state.content);
	const setContent = useEditorStore((state) => state.setContent);

	// The commands, the attachments and the pastes standing in the value, each
	// of which is drawn, stepped over and taken out whole.
	const atoms = useAtomStore((state) => state.atoms);

	const cursor = useEditorStore((state) => state.cursor);
	const setCursor = useEditorStore((state) => state.setCursor);
	const insertAt = useEditorStore((state) => state.insert);

	const unfold = useEditorStore((state) => state.unfold);
	const refold = useEditorStore((state) => state.refold);

	// A paste clicked open is folded back up once the cursor leaves it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-checked on every move and edit
	useEffect(() => {
		refold();
	}, [content, cursor, refold]);

	const selection = useEditorStore((state) => state.selection);
	const setSelection = useEditorStore((state) => state.setSelection);

	const isCompletionsOpen = useCompletionStore(
		(state) => state.isCompletionsOpen,
	);
	const isCompletionsEmpty = useCompletionStore(
		(state) => state.isCompletionsEmpty,
	);

	// The model and its config are in the footer now, which opens them.
	const project = useChatStore((state) => state.active.project);
	const placeholder = useMemo(
		() =>
			(project ? project.title || "untitled" : "(none)").slice(0, columns - 8),
		[columns, project],
	);

	// The atoms are painted before the markdown, so a command or an attachment
	// standing in the value keeps its own style whatever punctuation it carries.
	const highlight = useCodeHighlight(content);
	const partStatus = useEditorPartStore((state) => state.status);
	const { pending } = usePendingAttachments();
	const textareaAtoms = useMemo(
		() =>
			EditorUtils.textareaAtoms({ value: content, atoms, status: partStatus }),
		[content, atoms, partStatus],
	);
	const labels = useMemo(
		() => MarkdownUtils.labels({ highlight }),
		[highlight],
	);

	const styles = useMemo(
		() => ({
			...MarkdownUtils.styles(colorScheme),
			command: { color: colorScheme.primary, bold: true },
			attachment: { color: colorScheme.primary, bold: true },
			// Still being read: dimmed until it lands, and sending waits on it.
			pending: { color: colorScheme.textSubtle, italic: true },
			// Could not be read, and goes out as unavailable.
			failed: { color: "red" },
			paste: { color: colorScheme.textSubtle, bold: true },
		}),
		[colorScheme],
	);

	// The content and its atoms are what the editor holds, but the message
	// being written is what every other reader wants — so it is kept in step
	// here, the way the app keeps its own editor's `zData` in step on update.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-read on every change to what the editor holds
	useEffect(() => {
		ComposerService.getData({ client });
	}, [content, atoms]);

	const offset = TextareaUtils.offset(content, cursor);

	// Written after a `!`, the content is a command to run, completed on Tab.
	const isShell = useShellCommand().command !== null;
	const textareaRef = useRef<TextareaHandle>(null);
	const completeShell: TextareaCompleter = async ({
		value,
		offset,
		reason,
	}) => {
		const start =
			value.length - value.trimStart().length + ShellCommandUtils.PREFIX.length;
		if (offset < start) return null;
		const completions = await ShellCompletionService.complete({
			client,
			command: value.slice(start),
			offset: offset - start,
			reason,
		});
		return (
			completions && {
				start: completions.start + start,
				end: completions.end + start,
				items: completions.items,
			}
		);
	};
	const completion = useTextareaCompletion({
		value: content,
		offset,
		complete: isShell ? completeShell : undefined,
		onEdit: (edit) => textareaRef.current?.edit(edit),
	});

	// Ctrl+↑/↓ steps back through what was sent — or, in a command, through the
	// commands run — and forward again to what was being written.
	const sent = useSendHistory();
	const history = useTextareaHistory({ entries: sent });
	const recall = (direction: -1 | 1) => {
		const current = ComposerService.getData({ client });
		const isCommand = SendHistoryService.isCommand(current);
		const filter = (entry: typeof current) =>
			SendHistoryService.isCommand(entry) === isCommand;
		const entry =
			direction === -1
				? history.back(current, filter)
				: history.forward(current, filter);
		if (entry) ComposerService.setData({ client, data: entry });
	};

	/** Writes content in whole, with the cursor left where the write leaves it. */
	const write = ({ content: next, offset: to }: MarkdownWrite) => {
		setContent(next);
		setCursor(TextareaUtils.cursor(next, to));
	};

	// A markdown marker closes itself as it is opened, which the text area knows
	// nothing of: it writes the one character it was handed, and the write that
	// should have been made in its place is put in here instead.
	const handleChange = (next: string) => {
		// A command is no markdown, and its markers are written as they are.
		const isTyped =
			!isShell &&
			!selection &&
			next.length === content.length + 1 &&
			next.slice(0, offset) === content.slice(0, offset) &&
			next.slice(offset + 1) === content.slice(offset);

		const marked = isTyped
			? MarkdownUtils.marked({ value: content, offset, marker: next[offset] })
			: null;

		if (marked) write(marked);
		else setContent(next);
	};

	/** Writes text in at the cursor, over whatever is selected. */
	const insert = (text: string) => {
		insertAt(text, selection ? TextareaUtils.range(selection) : undefined);
		setSelection(null);
	};

	// A paste arrives whole rather than a key at a time, which is what lets a
	// long one be collapsed into an atom instead of filling the editor with it.
	// Terminals send their newlines as carriage returns, which the value holds
	// as line feeds. It is taken from the text area, which would otherwise
	// insert it as it stands.
	const paste = (text: string) => {
		const pasted = text.replace(/\r\n?/g, "\n");
		if (!pasted) return;

		// A file dragged onto a macOS terminal arrives as its escaped path
		// rather than its contents, so it is attached instead of dumped in as
		// text.
		const files = FilePasteUtils.detect(pasted);
		if (files) {
			const nodes = files.map((file) =>
				AttachmentService.create({
					client,
					item: {
						name: PathUtils.name(file.path),
						value: file.path,
						directory: file.directory,
					},
				}),
			);
			insert(
				nodes
					.map((node) => `${AtomUtils.fromNode({ content, node })} `)
					.join(""),
			);
			return;
		}

		// Pasted into a block of code already, it is code and goes in as it is.
		const isInCode = MarkdownUtils.codeBlocks(content).some(
			({ start, code }) => offset >= start && offset <= start + code.length,
		);
		const classified = isInCode ? null : EditorNodeUtils.paste(pasted);

		if (classified?.type === "node")
			insert(AtomUtils.fromNode({ content, node: classified.node }));
		else if (classified?.type === "code")
			insert(PasteUtils.fence(classified.text, classified.language));
		else insert(pasted);
	};

	// An image on the clipboard never reaches stdin: the terminal drops it, and
	// a paste either arrives empty or carries the file's name instead. Ctrl+V
	// goes to the clipboard itself, which is the only way to reach one — and
	// stands in for the paste altogether on terminals that cannot bracket one.
	//
	// Ctrl or Cmd with Shift and V pastes the clipboard's text exactly as it is,
	// with nothing folded away, fenced or attached. Shift is only told apart
	// over the kitty protocol, and Cmd only reaches here where the terminal
	// leaves it unbound.
	useInput(
		(input, key) => {
			if (input.toLowerCase() !== "v") return;
			const plain = key.shift && (key.ctrl || key.super);
			if (!plain && !key.ctrl) return;

			void (async () => {
				const clipboard = await ClipboardService.read();
				if (!clipboard) return;

				if (clipboard.type === "text") {
					if (plain) insert(clipboard.text.replace(/\r\n?/g, "\n"));
					else paste(clipboard.text);
					return;
				}
				// Files copied in Finder (or a file manager) attach the files
				// themselves, read from disk, rather than the icon standing in
				// for them; a plain paste writes out their paths instead.
				if (clipboard.type === "files") {
					if (plain) {
						insert(clipboard.paths.join("\n"));
						return;
					}
					for (const path of clipboard.paths) {
						try {
							if (!(await stat(path)).isFile()) continue;
							const data = await readFile(path);
							const type = await FileTypeUtils.getMime({ data, path });
							upload.mutate({
								kind: "ATTACHMENT",
								file: new File([data], basename(path), { type }),
							});
						} catch (error) {
							console.warn("[Editor] failed to read pasted file", path, error);
						}
					}
					return;
				}
				if (plain) return;

				const name = `Pasted-${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
				upload.mutate({
					kind: "ATTACHMENT",
					file: new File([clipboard.data], name, { type: "image/png" }),
				});
			})();
		},
		{ isActive: !disabled },
	);

	const isNavigating = isCompletionsOpen && !isCompletionsEmpty;

	/** The edit Tab, or Shift and Tab, makes in the list or the code the cursor is in. */
	const indent = (direction: 1 | -1) =>
		disabled || isNavigating
			? null
			: MarkdownUtils.indented({
					value: content,
					selection: selection ?? [offset, offset],
					direction,
				});

	// Tab moves the focus on, but for where the editor takes it: to fill in a
	// completion, to complete a command, or to indent a list or code. Shift+Tab keeps its
	// project/suggestion shortcuts here, and never steps the focus back.
	const keepTab = (direction: 1 | -1) =>
		direction === -1 || isNavigating || isShell || !!indent(direction);

	// Keys the text area would otherwise answer on its own: the completions take
	// Enter and the arrows while they are open.
	const handleKey = (input: string, key: Key) => {
		if (isCompletionsOpen && key.return && !key.ctrl && !key.meta) return true;

		if (
			isNavigating &&
			(key.upArrow ||
				key.downArrow ||
				key.leftArrow ||
				key.rightArrow ||
				(key.meta && (input === "b" || input === "f")))
		)
			return true;

		if (key.ctrl && (key.upArrow || key.downArrow) && !isNavigating) {
			recall(key.upArrow ? -1 : 1);
			return true;
		}

		// The completions fill in their item on Tab, and a command is completed.
		if (key.tab && !isNavigating && completion.handleKey(input, key))
			return true;
		if (key.tab) return isNavigating || indent(key.shift ? -1 : 1);

		// Ctrl+I only reaches here apart from Tab over the kitty protocol.
		if (key.ctrl && (input === "b" || input === "i"))
			return MarkdownUtils.toggled({
				value: content,
				selection: selection ?? [offset, offset],
				size: input === "b" ? 2 : 1,
			});
	};

	// The token breakdown opens over the chat from the top of the composer.
	const composerRef = useRef<DOMElement>(null);

	const submit = () => {
		if (isNavigating) return;
		// A paste still open goes out as the paste it was.
		refold(true);
		sendMessage.mutate();
	};

	return (
		<Panel id="editor" disabled={_disabled} sink onTab={keepTab}>
			{/* Drawn over what is above the editor, which stays where it is. */}
			{!disabled && (
				<Box
					ref={overlayRef}
					position="absolute"
					bottom="100%"
					left={0}
					right={0}
					flexDirection="column"
				>
					<Shell />
					<ShellCompletions completion={completion} />
					<Commands
						content={content}
						setContent={setContent}
						cursor={cursor}
						setCursor={setCursor}
					/>
					<Attachments
						content={content}
						setContent={setContent}
						cursor={cursor}
						setCursor={setCursor}
					/>
				</Box>
			)}
			{/* The footer stands in the bottom padding row, so the composer is no
			    taller for it. */}
			<Box
				ref={composerRef}
				paddingX={2}
				paddingTop={1}
				backgroundColor="interior"
				borderStyle="round"
				border={true}
				flexDirection="column"
			>
				<Textarea
					handle={textareaRef}
					focus={!disabled}
					value={content}
					onChange={handleChange}
					onPaste={paste}
					cursor={cursor}
					onCursorChange={setCursor}
					selection={selection}
					onSelectionChange={setSelection}
					// An atom is only ever stepped over, selected and deleted whole.
					atoms={textareaAtoms}
					// A newline carries the block it was pressed in on — a list keeps
					// its bullet, a quote its marker — rather than starting a bare line.
					onEnter={() => {
						const broken = selection
							? null
							: MarkdownUtils.broken({ value: content, offset });

						if (broken) write(broken);
						else insert("\n");
					}}
					onSubmit={submit}
					// A paste is clicked open, written out in full to be read and
					// edited until the cursor leaves it.
					onClick={unfold}
					onKey={handleKey}
					labels={labels}
					styles={styles}
					placeholder={placeholder}
				/>
				<EditorFooter
					usage={usage}
					categories={categories}
					tokensAnchor={composerRef}
					model={
						status === "unavailable" ? "no model available" : config?.model
					}
					unavailable={status === "unavailable"}
					maxModelWidth={Math.max(8, Math.floor(columns / 3))}
					canSend={
						!_disabled &&
						!sendMessage.isPending &&
						!pending &&
						!!content.trim() &&
						status === "ready"
					}
					onSend={submit}
					// As the app's send does: stop while a reply streams, unless
					// there is something written to send after it.
					onStop={
						stream && !content.trim() && !_disabled
							? () => AgentStreamService.abort(stream)
							: undefined
					}
				/>
			</Box>
		</Panel>
	);
}
