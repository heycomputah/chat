import { Button, Stack, Text } from "@mantine/core";
import { DownloadIcon } from "@phosphor-icons/react";
import { Audio, AudioPlayer, AudioSkin } from "@videojs/react/audio";
import { Video, VideoPlayer, VideoSkin } from "@videojs/react/video";
import { type CSSProperties, useState } from "react";
import { ControlUtils } from "#gui/core/utils/ControlUtils.ts";

/**
 * An audio or video file in a player, or a way to download it when it is in a
 * format the browser can't play.
 */
export default function Media({
	type,
	src,
	filename,
	style,
}: {
	type: "audio" | "video";
	src: string;
	filename?: string;
	style?: CSSProperties;
}) {
	// The source that failed, so another one is tried afresh.
	const [failed, setFailed] = useState<string | null>(null);

	if (failed === src) {
		return (
			<Stack align="center" gap="xs" p="md">
				<Text size="sm" c="dimmed" ta="center">
					This {type} can't be played here
				</Text>
				<Button
					variant="default"
					size="xs"
					leftSection={<DownloadIcon size={16} />}
					onClick={async () => {
						const data = await (await fetch(src)).blob();
						await ControlUtils.download({ filename, mime: data.type, data });
					}}
				>
					Download
				</Button>
			</Stack>
		);
	}

	const onError = () => setFailed(src);

	return type === "audio" ? (
		<AudioPlayer title={filename}>
			<AudioSkin style={style}>
				<Audio src={src} playsInline onError={onError} />
			</AudioSkin>
		</AudioPlayer>
	) : (
		<VideoPlayer title={filename}>
			<VideoSkin style={style}>
				<Video src={src} playsInline onError={onError} />
			</VideoSkin>
		</VideoPlayer>
	);
}
