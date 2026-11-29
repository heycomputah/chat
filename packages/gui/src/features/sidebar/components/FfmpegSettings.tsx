import { ActionIcon, Box, Button, Group, Stack, Text } from "@mantine/core";
import { ArrowClockwiseIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { SurfaceUtils } from "#client/features/agent/utils/SurfaceUtils.ts";
import { useFfmpeg } from "#client/features/file/hooks/useFfmpeg.ts";
import Requirement, {
	requirementDetailStyle,
} from "#gui/core/components/Requirement.tsx";

/**
 * The ffmpeg media is converted with for models that can't read it: whether
 * the machine has one, the WebAssembly one used where it does not, and
 * installing it.
 */
export default function FfmpegSettings() {
	const { ffmpegStatus, recheckFfmpeg, installFfmpeg, installProgress } =
		useFfmpeg();
	const isChecking =
		ffmpegStatus.isFetching || recheckFfmpeg.isPending || !ffmpegStatus.data;
	const report = recheckFfmpeg.data ?? ffmpegStatus.data;
	const busy = isChecking || installFfmpeg.isPending;

	return (
		<Stack gap="xs">
			<Group justify="space-between" wrap="nowrap" align="flex-start">
				<Box>
					<Text size="sm">Media</Text>
					<Text size="xs" c="dimmed">
						Converts audio, video and images for models that can't read them
					</Text>
				</Box>
				<ActionIcon
					variant="transparent"
					loading={isChecking}
					aria-label="Recheck FFmpeg"
					onClick={() => recheckFfmpeg.mutate()}
				>
					<ArrowClockwiseIcon size={18} />
				</ActionIcon>
			</Group>
			{report && !isChecking && (
				<>
					{report.requirements.map((requirement) => (
						<Requirement
							key={requirement.key}
							label={requirement.label}
							found={requirement.found}
							optional={requirement.optional}
						>
							<Text size="xs" c="dimmed" style={requirementDetailStyle}>
								{requirement.detail}
							</Text>
						</Requirement>
					))}
					{report.install && (
						<Group gap="xs" wrap="nowrap">
							<Button
								size="compact-xs"
								variant="light"
								loading={installFfmpeg.isPending}
								disabled={busy && !installFfmpeg.isPending}
								onClick={() => installFfmpeg.mutate()}
							>
								Install {report.install}
							</Button>
							{installProgress && (
								<Text size="xs" c="dimmed" truncate>
									{SurfaceUtils.progress(installProgress)}
								</Text>
							)}
						</Group>
					)}
					{report.note && (
						<Text size="xs" c="dimmed">
							{report.note}
						</Text>
					)}
					{[report.error, installFfmpeg.data, installFfmpeg.error?.message]
						.filter(Boolean)
						.map((message) => (
							<Group key={message} gap="xs" c="red" wrap="nowrap">
								<WarningCircleIcon size={14} />
								<Text size="xs">{message}</Text>
							</Group>
						))}
				</>
			)}
		</Stack>
	);
}
