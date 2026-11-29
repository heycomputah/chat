import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { zConfig } from "#core/features/data/types/message.ts";

export const zStorage = z.looseObject({
	config: zConfig,
});
export type zStorage = z.infer<typeof zStorage>;

const PATH = join(homedir(), ".computah/chat/cli.json");
const PATH_ALT = join(homedir(), ".computah/chat/cli2.json");

let override: string | null = null;

export const StorageService = {
	path: () => override ?? PATH,

	cache: null as Record<string, unknown> | null,

	getOverride: () => {
		return override;
	},

	setOverride: (value: boolean | string | null) => {
		if (value === true) override = PATH_ALT;
		else if (value === false) override = null;
		else override = value;
		StorageService.cache = null;
	},

	init: () => {
		const path = StorageService.path();
		if (!StorageService.cache) {
			if (!existsSync(path)) {
				mkdirSync(dirname(path), { recursive: true });
				writeFileSync(path, JSON.stringify({}));
			}
			StorageService.cache = JSON.parse(readFileSync(path, "utf-8"));
		}
	},

	get: <T>(key: keyof zStorage): T | null => {
		StorageService.init();
		return (StorageService.cache?.[key] ?? null) as T | null;
	},

	set: <T>(key: keyof zStorage, value: T) => {
		StorageService.init();
		StorageService.cache = { ...StorageService.cache, [key]: value };
		writeFileSync(
			StorageService.path(),
			JSON.stringify(StorageService.cache),
			"utf-8",
		);
	},
};
