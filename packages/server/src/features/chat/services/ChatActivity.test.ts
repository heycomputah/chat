import { mockConfig } from "#core/tests.ts";
import { ChatEventService } from "#server/features/chat/services/ChatEventService.ts";
import { ChatService } from "#server/features/chat/services/ChatService.ts";
import { MessageService } from "#server/features/message/services/MessageService.ts";
import { testUser } from "#server/tests.ts";

const user = testUser();
const at = (time: string) => Temporal.PlainDateTime.from(`2030-01-01T${time}`);

const createChat = async (
	messages: { createdAt: string; updatedAt?: string }[],
) => {
	const first = await MessageService.createMessage({
		user,
		author: "USER",
		config: mockConfig(),
		data: [],
	});
	const rows = [first];
	while (rows.length < messages.length)
		rows.push(
			await MessageService.createMessage({
				user,
				author: "MODEL",
				config: mockConfig(),
				data: [],
				chat: first.chatId,
			}),
		);
	for (const [i, { createdAt, updatedAt }] of messages.entries())
		await db.orm.public.Message.where({ id: rows[i].id }).updateFirst({
			createdAt: at(createdAt),
			updatedAt: updatedAt ? at(updatedAt) : null,
		});
	return first.chatId;
};

describe("chat activity", () => {
	it("orders by the last message added, and reads as unread by the last written", async () => {
		// Written to last, but added to first.
		const rewritten = await createChat([
			{ createdAt: "01:00", updatedAt: "09:00" },
			{ createdAt: "02:00" },
		]);
		const added = await createChat([
			{ createdAt: "01:00" },
			{ createdAt: "03:00" },
		]);

		const { chats } = await ChatService.getChats({ user });
		expect(chats.map((chat) => chat.id)).toEqual([added, rewritten]);
		expect(chats.map((chat) => chat.messages)).toEqual([
			[{ createdAt: at("03:00"), updatedAt: null }],
			[{ createdAt: at("02:00"), updatedAt: at("09:00") }],
		]);
		expect(chats.every((chat) => chat.unread)).toBe(true);

		// Read as of the rewrite rather than now, which is before it.
		await ChatEventService.read({ userId: user.id, chatId: rewritten });
		const chat = await ChatService.getChat({ user, chat: rewritten });
		expect(chat.readAt).toEqual(at("09:00"));
		expect(chat.unread).toBe(false);
	});

	it("lists a chat without messages", async () => {
		const id = await createChat([{ createdAt: "01:00" }]);
		await db.orm.public.Message.where({ chatId: id }).deleteAll();
		const chat = await ChatService.getChat({ user, chat: id });
		expect(chat.messages).toEqual([]);
	});
});
