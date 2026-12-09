import { z } from "zod";
import { zStringify } from "#core/core/types/common.ts";
import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import { ThemeUtils } from "#core/core/utils/ThemeUtils.ts";
import { zConfig } from "#core/features/data/types/message.ts";
import { zModelFeature } from "#core/features/provider/types/model.ts";
import type {
	ProviderState,
	ProviderStatus,
} from "#core/features/provider/types/provider.ts";

export const zCache = z.object({
	providers: z.array(z.custom<ProviderState<ProviderStatus>>()).default([]),
});
export type zCache = z.infer<typeof zCache>;

export const zMCPServers = z
	.record(
		z.string().regex(/^[a-z0-9-_]+$/),
		z.union([
			z.object({
				url: z.string(),
				headers: z.record(z.string(), zStringify).optional(),
			}),
			z.object({
				command: z.string(),
				args: z.array(z.string()).optional(),
				env: z.record(z.string(), zStringify).optional(),
			}),
		]),
	)
	.optional();
export type zMCPServers = z.infer<typeof zMCPServers>;

export const zCommand = z.object({
	command: z.string().min(1),
	whitelist: z.boolean(),
});
export type zCommand = z.infer<typeof zCommand>;

export const zFolder = z.object({
	path: z.string().min(1),
	whitelist: z.boolean(),
});
export type zFolder = z.infer<typeof zFolder>;

/**
 * A project's script that the app runs and keeps alive on request: a dev
 * server, a watcher, a worker. `id` names its process on every host, so a
 * launch keeps its process across renames.
 */
export const zLaunch = z.object({
	id: z.string().min(1),
	name: z.string().trim().min(1),
	script: z.string().trim().min(1),
	/**
	 * The one process signals are sent to, as a regular expression matched
	 * against the full command line of each process the launch is made of.
	 * Empty or unset, a signal goes to the launch and everything it started.
	 */
	signalTarget: z
		.string()
		.trim()
		.refine((pattern) => {
			try {
				new RegExp(pattern);
				return true;
			} catch {
				return false;
			}
		}, "Not a valid regular expression")
		.optional(),
});
export type zLaunch = z.infer<typeof zLaunch>;

export const zHiddenModels = z.partialRecord(
	zModelFeature.exclude(["language:tools"]),
	z.array(zConfig.pick({ model: true, provider: true })),
);
export type zHiddenModels = z.infer<typeof zHiddenModels>;

/**
 * How the terminal UI draws images: `auto` picks the best protocol the
 * terminal supports, `none` stands each image as a link that opens it.
 */
export const zTuiImages = z.enum(["auto", "none"]);
export type zTuiImages = z.infer<typeof zTuiImages>;

export const zSettings = z
	.object({
		instructions: z.array(z.string()),
		commands: z.array(zCommand),
		folders: z.array(zFolder),
		/** A project's own: launches never come from the user's settings. */
		launches: z.array(zLaunch),
		memoryBudget: z.number(),
		useEmbeddingSearch: z.boolean(),
		embeddingConfig: zConfig.nullable(),
		subagentConfig: zConfig.nullable(),
		dreamConfig: zConfig.nullable(),
		preferredWebProvider: z.string().nullable(),
		hiddenModels: zHiddenModels,
		useProviderCache: z.boolean(),
		useBrowserModels: z.boolean(),
		theme: z.enum(ThemeUtils.themes),
		codeTheme: z.enum(ThemeUtils.codeThemes),
		/** Code is drawn on its theme's background, rather than the app's. */
		codeThemeBackground: z.boolean(),
		tuiImages: zTuiImages,
		providers: z.record(z.string(), z.any()).optional(),
		mcpServers: zMCPServers,
		presets: z.record(z.string(), zConfig),
	})
	.partial();
export type zSettings = z.infer<typeof zSettings>;

export const zUser = z.object({
	id: z.string(),
	name: z.string().default(CommonUtils.defaultName),
	settings: zSettings,
	isEphemeral: z.boolean().nullable(),
});
export type zUser = z.infer<typeof zUser>;
