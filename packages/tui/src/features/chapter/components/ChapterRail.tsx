import {
	Popover,
	type ScrollRail,
	Text,
	useMouseInput,
	useMouseLayer,
} from "better-ink-ui";
import { type DOMElement, Box as InkBox } from "ink";
import { useRef } from "react";
import type { Chapter } from "#client/features/chapter/types/chapter.ts";
import { ChapterUtils } from "#client/features/chapter/utils/ChapterUtils.ts";
import { useWidth } from "#tui/core/hooks/useWidth.ts";

/** Widest a hovered mark's label is drawn, in columns. */
const LABEL_WIDTH = 60;

/** Rows between marks, where the track has room for them: one left blank. */
const GAP = 2;

/** Rows kept clear above the end's mark on the last row. */
const END_ROOM = GAP;

/** Rows below the top of the viewport a chapter counts as the one being read from. */
const READING_LINE = 2;

/** Which mark is drawn on a row more than one falls on: the one that matters most. */
const weight = (chapter: Chapter, current: boolean) =>
	chapter.type === "end"
		? 3
		: chapter.type === "toolCall"
			? 2
			: current
				? 1
				: 0;

const captionOf = (chapter: Chapter) =>
	chapter.type === "message"
		? "You"
		: chapter.type === "end"
			? "Latest"
			: chapter.state === "feedback"
				? "Waiting on you"
				: "Running";

const glyphOf = (chapter: Chapter) =>
	chapter.type === "toolCall" ? "•" : chapter.type === "end" ? "↓" : "━";

/**
 * The chat's chapters, listed in order in the column beside the transcript's
 * scrollbar: a line for every message of the user's, a dot for every call
 * still going. The one being read is highlighted, and pointing at a mark
 * shows what it is.
 *
 * Marks are spaced evenly rather than set where their messages sit, as the
 * app's are: messages out of view are only estimated until drawn, so
 * positions taken from the layout would shift every time scrolling draws one.
 * Shown whenever there is a chapter, scrolling or not.
 *
 * The chat's end is kept apart, on the last row, and shown while the view is
 * away from the bottom; its row is kept either way, so the rest don't move as
 * it comes and goes.
 */
export default function ChapterRail({
	rail,
	chapters,
	end = null,
	onChapter,
}: {
	rail: ScrollRail;
	chapters: Chapter[];
	end?: Chapter | null;
	onChapter: (chapter: Chapter) => void;
}) {
	const columns = useWidth();

	// Over the rows between the first and the last, so both ends can be used.
	const last = Math.max(0, rail.viewport - 1);
	const positions = ChapterUtils.stack({
		count: chapters.length,
		track: Math.max(0, last - END_ROOM),
		gap: GAP,
	}).map(Math.round);
	// The view lays out every child, drawn or not, so the one under the reading
	// line is where it is. A call counts from the message it is in. Resting at
	// the bottom, the last chapter in sight is the one read.
	const atBottom = rail.offset >= rail.content - rail.viewport;
	const current = ChapterUtils.getCurrent({
		tops: chapters.map((chapter) => rail.tops[chapter.index] ?? 0),
		at: rail.offset + (atBottom ? last : READING_LINE),
	});

	// One mark to a row.
	const rows = new Map<number, { chapter: Chapter; current: boolean }>();
	const hold = (row: number, chapter: Chapter, isCurrent: boolean) => {
		const held = rows.get(row);
		if (
			!held ||
			weight(chapter, isCurrent) > weight(held.chapter, held.current)
		)
			rows.set(row, { chapter, current: isCurrent });
	};
	chapters.forEach((chapter, index) => {
		hold(positions[index] ?? 0, chapter, index === current);
	});
	if (end && chapters.length && !atBottom) hold(last, end, false);
	const marks = [...rows].map(([row, mark]) => ({ row, ...mark }));

	const { mouseRef } = useMouseInput({
		onClick: ({ index, event }) => {
			if (event.button !== "left") return;
			const chapter = marks[index]?.chapter;
			if (chapter) onChapter(chapter);
		},
	});

	// Takes the mouse over the column, so pressing a mark never starts a
	// selection in the content beneath.
	const columnRef = useRef<DOMElement | null>(null);
	useMouseLayer(columnRef, chapters.length > 0);

	if (!chapters.length) return null;

	const width = Math.max(10, Math.min(LABEL_WIDTH, columns - 6));

	return (
		<InkBox
			ref={columnRef}
			position="absolute"
			top={0}
			right={1}
			width={1}
			height={rail.viewport}
		>
			{marks.map((mark, index) => (
				<InkBox
					key={mark.chapter.key}
					ref={(node) => mouseRef(node, index)}
					position="absolute"
					top={mark.row}
					left={0}
					width={1}
					height={1}
				>
					{/* Its label, beside it over the transcript, while pointed at. */}
					<Popover
						position="left"
						offset={1}
						toggleOnClick={false}
						closeOnClickOutside={false}
						contentProps={{ border: false, maxWidth: width }}
						content={
							<Text wrap="truncate-end">
								<Text color="textSubtle">{`${captionOf(mark.chapter)} · `}</Text>
								<Text color="text">{mark.chapter.label}</Text>
							</Text>
						}
					>
						{({ isOpen }) => (
							<Text
								color={
									mark.chapter.type === "toolCall"
										? mark.chapter.state === "feedback"
											? "yellow"
											: "#ff9d3c"
										: isOpen || mark.current
											? "primary"
											: "textSubtle"
								}
							>
								{glyphOf(mark.chapter)}
							</Text>
						)}
					</Popover>
				</InkBox>
			))}
		</InkBox>
	);
}
