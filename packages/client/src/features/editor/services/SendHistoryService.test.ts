import { beforeEach, describe, expect, it } from "vitest";
import type { Client } from "#client/client.ts";
import { ComposerService } from "#client/features/editor/services/ComposerService.ts";
import { SendHistoryService } from "#client/features/editor/services/SendHistoryService.ts";
import { useComposerStore } from "#client/features/editor/stores/useComposerStore.ts";
import { useSendHistoryStore } from "#client/features/editor/stores/useSendHistoryStore.ts";
import type { zData } from "#core/features/data/types/part.ts";
import { DataUtils } from "#core/features/data/utils/DataUtils.ts";

let held: zData = [];
const getText = () => DataUtils.getText({ data: held, join: "" });

const client = {
	getStorage: () => undefined,
	setStorage: () => {},
	input: {
		getData: () => held,
		getText,
		setData: ({ data }: { data: zData }) => {
			held = data;
		},
	},
} as unknown as Client;

const write = (text: string) => {
	held = ComposerService.fromText(text);
};
const send = (text: string) =>
	SendHistoryService.push({ client, data: ComposerService.fromText(text) });
const step = (direction: -1 | 1) => {
	SendHistoryService.step({ client, direction });
	return getText();
};

beforeEach(() => {
	useSendHistoryStore.setState({ entries: [], isLoaded: false, recall: null });
	useComposerStore.getState().write();
	for (const text of ["one", "!ls /usr", "two", "!pwd"]) send(text);
	write("");
});

describe("SendHistoryService.step", () => {
	it("goes back through messages, stops at the oldest, and returns to the draft", () => {
		write("draft");
		expect(step(1)).toBe("draft");
		expect(step(-1)).toBe("two");
		expect(step(-1)).toBe("one");
		expect(step(-1)).toBe("one");
		expect(step(1)).toBe("two");
		expect(step(1)).toBe("draft");
	});

	it("goes through commands alone from a command", () => {
		write("!");
		expect(step(-1)).toBe("!pwd");
		expect(step(-1)).toBe("!ls /usr");
		expect(step(1)).toBe("!pwd");
		expect(step(1)).toBe("!");
	});

	it("keeps an edit to an entry until something is sent", () => {
		step(-1);
		write("two, edited");
		expect(step(-1)).toBe("one");
		expect(step(1)).toBe("two, edited");
		send("two");
		write("");
		expect(step(-1)).toBe("two");
	});
});

describe("ComposerService.getData", () => {
	it("reads a command as its text alone, but not an edited message", () => {
		const attachment = {
			type: "command" as const,
			id: "a",
			name: "bin",
		};
		const data = [[...ComposerService.fromText("!ls ").flat(), attachment]];
		const input = {
			...client.input,
			getData: () => data,
			getText: () => "!ls /bin",
		};
		const withChip = { ...client, input } as Client;

		expect(ComposerService.getData({ client: withChip })).toMatchObject([
			[{ type: "text", value: "!ls /bin" }],
		]);
		useComposerStore.setState({
			mode: { kind: "edit", message: {} as never, truncate: true },
		});
		expect(ComposerService.getData({ client: withChip })).toEqual(data);
	});
});
