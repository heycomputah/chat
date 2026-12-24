import { ChatService } from "#server/features/chat/services/ChatService.ts";
import { SettingsService } from "#server/features/user/services/SettingsService.ts";
import { testUser } from "#server/tests.ts";

const user = testUser();
const other = testUser();

describe("SettingsService", () => {
	it("rejects invalid settings", async () => {
		await expect(
			SettingsService.setSettings({
				user,
				update: () => ({ embeddingConfig: "invalid" }) as never,
			}),
		).rejects.toThrow();
	});

	it("accepts valid settings", async () => {
		await expect(
			SettingsService.setSettings({
				user,
				update: () => ({ useBrowserModels: false }),
			}),
		).resolves.not.toThrow();
	});

	it("keeps every one of several edits made at once", async () => {
		const project = await ChatService.createProject({ user });
		const names = Array.from({ length: 8 }, (_, i) => `${i}`);
		for (const target of [undefined, project.id]) {
			await Promise.all(
				names.map((name) =>
					SettingsService.setSettings({
						user,
						project: target,
						update: (settings) => ({
							...settings,
							instructions: [...(settings.instructions ?? []), name],
						}),
					}),
				),
			);
			const { instructions } = await SettingsService.getSettings({
				user,
				project: target,
			});
			expect(instructions?.toSorted()).toEqual(names);
		}
	});

	it("refuses another user's project", async () => {
		const project = await ChatService.createProject({ user: other });
		await expect(
			SettingsService.setSettings({
				user,
				project: project.id,
				update: () => ({ useBrowserModels: false }),
			}),
		).rejects.toThrow("missing project");
	});
});
