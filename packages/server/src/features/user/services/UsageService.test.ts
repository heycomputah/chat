import { zConfig } from "#core/features/data/types/message.ts";
import { FileUtils } from "#core/features/file/utils/FileUtils.ts";
import { FileService } from "#server/features/file/services/FileService.ts";
import { MessageService } from "#server/features/message/services/MessageService.ts";
import { UploadFileService } from "#server/features/upload/services/UploadFileService.ts";
import { UsageService } from "#server/features/user/services/UsageService.ts";
import { testUser } from "#server/tests.ts";

const MB = 1024 * 1024;
const config = zConfig.parse({ provider: "test", model: "test" });

/** A user message carrying `bytes` of attached file. */
const withFile = (bytes: number) => ({
	author: "USER" as const,
	config,
	data: [
		[
			{
				id: "file",
				type: "file" as const,
				name: "blob.bin",
				mime: "application/octet-stream",
				data: FileUtils.getBase64FromBytes({ data: new Uint8Array(bytes) }),
			},
		],
	],
});

describe("UsageService", () => {
	const user = testUser();

	it("caps what an anonymous account stores, and lets it free space", async () => {
		expect(await UsageService.getUsage({ user })).toBe(0);

		// About 5.3 MB once base64 encoded.
		const first = await MessageService.createMessage({
			user,
			...withFile(4 * MB),
		});
		const used = await UsageService.getUsage({ user });
		expect(used).toBeGreaterThan(5 * MB);

		await expect(
			MessageService.createMessage({
				user,
				chat: first.chatId,
				...withFile(4 * MB),
			}),
		).rejects.toThrow(/Anonymous accounts can store up to 10\.0 MB/);

		await expect(
			UploadFileService.upload({
				user,
				kind: "ATTACHMENT",
				files: [["big.bin", new Uint8Array(5 * MB).fill(1).buffer]],
			}),
		).rejects.toThrow(/Anonymous accounts/);

		await expect(
			FileService.writeFile({
				user,
				chat: first.chatId,
				path: `/mnt/chat/${first.chatId}/big.txt`,
				content: "x".repeat(5 * MB),
			}),
		).rejects.toThrow(/Anonymous accounts/);

		// Nothing that failed was stored.
		expect(await UsageService.getUsage({ user })).toBe(used);

		// Shrinking is always allowed, and makes room again.
		await MessageService.updateMessage({
			user,
			message: first.id,
			...withFile(1024),
		});
		expect(await UsageService.getUsage({ user })).toBeLessThan(MB);
		await MessageService.createMessage({
			user,
			chat: first.chatId,
			...withFile(4 * MB),
		});
	});

	it("doesn't cap a signed-in account", async () => {
		await expect(
			UsageService.assertCanStore({
				user: { id: user.id, isAnonymous: false },
				bytes: 100 * MB,
			}),
		).resolves.toBeUndefined();
	});
});
