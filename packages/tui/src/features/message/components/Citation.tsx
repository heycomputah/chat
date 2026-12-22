import { Popover, Text } from "better-ink-ui";
import { useWindowSize } from "ink";
import { type ReactNode, useMemo } from "react";
import { ComponentUtils } from "#client/core/utils/ComponentUtils.ts";
import { useMessageStore } from "#client/features/message/stores/useMessageStore.ts";
import {
	type Source,
	SourceUtils,
} from "#core/features/data/utils/SourceUtils.ts";
import Anchor from "#tui/core/components/Anchor.tsx";
import SourceChip from "#tui/features/message/components/SourceChip.tsx";

const CARD_WIDTH = 60;
/** The app clamps a citation's title to two lines. */
const TITLE_LINES = 2;

const clip = (text: string, length: number) =>
	text.length > length ? `${text.slice(0, length - 1)}…` : text;

/** The citations of a span of text, one emoji for each source it cites. */
export function Citations({
	sources: sourceKeys,
	cited,
}: {
	/** The keys of the sources cited, as the model gave them. */
	sources: string;
	/** What they are attached to, which a web source's snippet is picked by. */
	cited?: ReactNode;
}) {
	// Only citations need to rerender when the chat's sources change.
	const sources = useMessageStore((state) => state.sources);
	const keys = SourceUtils.matchKeys({ sources, keys: sourceKeys });

	return keys.map((key) => (
		<Citation key={key} sourceKey={key} sources={sources} cited={cited} />
	));
}

/**
 * A citation's emoji, inline in the text it cites. Hovering it, or clicking
 * it, opens a {@link CitationCard} with the source.
 */
export function Citation({
	sourceKey,
	sources,
	cited,
}: {
	sourceKey: string;
	sources?: Source[];
	/** What the citation is attached to, which a web source's snippet is picked by. */
	cited?: ReactNode;
}) {
	return (
		<>
			{" "}
			<Popover
				// Only built once the card opens, so a render costs nothing past the emoji.
				content={({ close }) => (
					<CitationCard
						sourceKey={sourceKey}
						sources={sources}
						cited={cited}
						onClose={close}
					/>
				)}
				contentProps={{ width: CARD_WIDTH }}
			>
				{({ isOpen }) => (
					<Text backgroundColor={isOpen ? "interior" : undefined}>
						{SourceUtils.getEmoji({ sources, key: sourceKey })}
					</Text>
				)}
			</Popover>
		</>
	);
}

/**
 * The card a citation opens. A source that has a chip shows it, which opens
 * the source in the chat's sources; any other, its title and description.
 */
function CitationCard({
	sourceKey,
	sources,
	cited,
	onClose,
}: {
	sourceKey: string;
	sources?: Source[];
	cited?: ReactNode;
	onClose: () => void;
}) {
	const { columns } = useWindowSize();
	// A web source's snippet is not free.
	const citedText = ComponentUtils.text({ children: cited });
	const source = useMemo(
		() => SourceUtils.getDisplay({ sources, key: sourceKey, text: citedText }),
		[sources, sourceKey, citedText],
	);
	// Inside the card's border and padding, narrowed with the window.
	const inner = Math.max(1, Math.min(CARD_WIDTH, columns) - 4);

	return (
		<>
			{source.type === "web" && (
				<>
					<SourceChip
						path={`web:${source.value.url}`}
						web={source.value}
						onOpen={onClose}
					>
						<Text bold wrap="truncate-end">
							{source.value.title || source.value.url}
						</Text>
					</SourceChip>
					<Anchor href={source.value.url} color="textSubtle">
						{clip(source.value.url, inner)}
					</Anchor>
				</>
			)}
			{(source.type === "memory" ||
				source.type === "action" ||
				source.type === "chat") && (
				<SourceChip path={`${source.type}:${source.value.id}`} onOpen={onClose}>
					<Text wrap="truncate-end">{source.title}</Text>
				</SourceChip>
			)}
			{source.type === "file" && (
				<SourceChip
					path={source.value.path}
					directory={source.value.directory}
					onOpen={onClose}
				>
					<Text wrap="truncate-start">{source.value.path}</Text>
				</SourceChip>
			)}
			{(source.type === "toolCall" || source.type === "unknown") && (
				<>
					<Text bold>{clip(source.title, inner * TITLE_LINES)}</Text>
					<Text color="textSubtle">{source.description}</Text>
				</>
			)}
		</>
	);
}
