import { Box } from "better-ink-ui";
import type { DOMElement } from "ink";
import type { RefObject } from "react";
import type {
	Categories,
	Usage,
} from "#client/features/editor/hooks/useEstimatedTokens.ts";
import Button from "#tui/core/components/Button.tsx";
import { useAppStore } from "#tui/core/stores/useAppStore.ts";
import type { Color } from "#tui/core/utils/ColorTypes.ts";
import TokenUsage from "#tui/features/editor/components/TokenUsage.tsx";

/**
 * The composer's bottom row, as the app's right section: the token pie, which
 * shows the breakdown while hovered; the model, which opens `/config`; and
 * send, or stop while a reply streams.
 */
export default function EditorFooter({
	usage,
	categories,
	tokensAnchor,
	model,
	unavailable,
	maxModelWidth,
	canSend,
	onSend,
	onStop,
}: {
	usage: Usage<Color>;
	categories: Categories;
	/** What the breakdown opens above. */
	tokensAnchor: RefObject<DOMElement | null>;
	model: string | undefined;
	unavailable: boolean;
	maxModelWidth: number;
	canSend: boolean;
	onSend: () => void;
	/** Stands in for send while a reply streams and nothing is written. */
	onStop?: () => void;
}) {
	const setFocus = useAppStore((state) => state.setFocus);

	return (
		<Box justifyContent="flex-end" flexShrink={0} gap={1}>
			<Box paddingRight={1}>
				<TokenUsage
					usage={usage}
					categories={categories}
					anchor={tokensAnchor}
				/>
			</Box>
			<Button
				color={unavailable ? "redBright" : "textSubtle"}
				wrap="truncate-start"
				onClick={() => setFocus("config")}
				label={
					!model
						? "config"
						: model.length > maxModelWidth
							? `…${model.slice(1 - maxModelWidth)}`
							: model
				}
			/>
			{onStop ? (
				<Button label="stop" onClick={onStop} />
			) : (
				<Button label="send" disabled={!canSend} onClick={onSend} />
			)}
		</Box>
	);
}
