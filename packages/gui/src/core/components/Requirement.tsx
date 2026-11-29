import { Box, Card, Group, Stack, Text } from "@mantine/core";
import {
	CheckCircleIcon,
	WarningCircleIcon,
	XCircleIcon,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";

/** A requirement's detail: often a path, cut short rather than wrapped. */
export const requirementDetailStyle = {
	fontFamily: "monospace",
	overflow: "hidden",
	textOverflow: "ellipsis",
	whiteSpace: "nowrap",
} as const;

/** One thing something needs, found or not, with what to say or do about it. */
export default function Requirement({
	label,
	found,
	optional,
	children,
}: {
	label: string;
	found: boolean;
	/** Missing it only limits what can be done, so it warns rather than fails. */
	optional?: boolean;
	children: ReactNode;
}) {
	return (
		<Card withBorder padding="xs">
			<Group wrap="nowrap" align="flex-start">
				<Box pt={2} c={found ? "green" : optional ? "yellow" : "red"}>
					{found ? (
						<CheckCircleIcon size={16} />
					) : optional ? (
						<WarningCircleIcon size={16} />
					) : (
						<XCircleIcon size={16} />
					)}
				</Box>
				<Stack gap={5} miw={0} flex={1}>
					<Text size="xs">{label}</Text>
					{children}
				</Stack>
			</Group>
		</Card>
	);
}
