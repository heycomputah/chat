import { useChatStore } from "#client/features/chat/stores/useChatStore.ts";
import type { ShellCapability } from "#core/core/types/capability.ts";
import { SettingsUtils } from "#core/core/utils/SettingsUtils.ts";

type Target = {
	id: string | null;
	candidates: string[];
};

/** A project and its folders, for finding the one the runtime opens in. */
type LaunchProject = { id: string; title: string | null; folders: string[] };

export const WorkingDirectoryService = {
	create: ({
		shell,
		activate,
		projects,
	}: {
		shell?: ShellCapability;
		/** Every project with folders, to open the one launched inside. */
		projects?: () => Promise<LaunchProject[]>;
		activate: (selection: {
			chatId: string | null;
			projectId: string | null;
		}) => Promise<Target>;
	}) => {
		const startingCwd = shell?.cwd?.();
		let queue: Promise<unknown> = startingCwd ?? Promise.resolve();
		let selection = "";
		let active = "";
		/** The folders that resolved here, in their order: the primary first. */
		let resolved: string[] = [];

		/**
		 * The paths that exist on this device, in order, each resolved from the
		 * launch directory; all of them when the shell can't tell. Leaves the
		 * shell in its original directory; only call inside `queue`, which owns
		 * the shell's directory.
		 */
		const available = async (paths: string[]) => {
			if (!shell?.chdir || !startingCwd) return paths;
			const found: string[] = [];
			const original = await startingCwd;
			for (const path of paths) {
				try {
					await shell.chdir({ path: original });
					await shell.chdir({ path });
					found.push(path);
				} catch {
					/* Not on this device. */
				}
			}
			await shell.chdir({ path: original });
			return found;
		};

		const sync = () => {
			const chat = useChatStore.getState().active;
			const chatId = chat.chatId;
			const projectId = chatId ? null : (chat.project?.id ?? null);

			const key = JSON.stringify([chatId, projectId]);
			if (key === selection) return;

			selection = key;
			queue = queue
				.catch(() => {})
				.then(async () => {
					let target: Target;
					try {
						target =
							chatId || projectId
								? await activate({ chatId, projectId })
								: { id: null, candidates: [] };
					} catch (error) {
						active = "";
						resolved = [];
						if (shell?.chdir && startingCwd)
							await shell.chdir({ path: await startingCwd });
						throw error;
					}

					const next = JSON.stringify(target);
					if (next === active) return;

					active = next;
					resolved = [];
					if (!shell?.chdir || !startingCwd) return;

					// Folders sync across devices: start in the first that exists here.
					const original = await startingCwd;
					const found = await available(target.candidates);
					try {
						await shell.chdir({ path: original });
						if (found[0]) await shell.chdir({ path: found[0] });
					} catch {
						await shell.chdir({ path: original });
					}
					resolved = found;
				});
			void queue.catch((error) =>
				console.warn("Working directory activation failed", error),
			);
		};

		const unsubscribe = useChatStore.subscribe((state) => state.active, sync);

		sync();

		// Launched inside a project's folder: open that project, unless
		// something else was opened first. Folders sync across devices, so a
		// project's primary is its first folder on this one.
		const launched = (async () => {
			if (!startingCwd || !projects) return;
			const [cwd, list] = await Promise.all([startingCwd, projects()]);
			const probe = queue
				.catch(() => {})
				.then(async () => {
					const here = await shell?.cwd?.();
					try {
						// One at a time: probing moves the shell's directory.
						const result = [];
						for (const project of list)
							result.push({
								project,
								folders: await available(project.folders),
							});
						return result;
					} finally {
						if (here) await shell?.chdir?.({ path: here });
					}
				});
			queue = probe;
			const onDevice = await probe;
			const project = SettingsUtils.launchProject({
				projects: onDevice,
				cwd,
				toShellPath: (path) => shell?.toShellPath?.({ path }) ?? path,
			});
			const { active, start } = useChatStore.getState();
			if (project && active.status === "new" && !active.project)
				start({ id: project.project.id, title: project.project.title });
		})().catch((error) =>
			console.warn("Opening the launch project failed", error),
		);

		const ready = async () => {
			await launched;
			sync();
			await queue;
		};

		return {
			ready,
			/** Where the runtime was launched, before any folder moved it. */
			origin: async () => (await startingCwd?.catch(() => null)) ?? null,
			folders: async () => {
				await ready().catch(() => {});
				return resolved;
			},
			refresh: () => {
				selection = "";
				sync();
			},
			dispose: unsubscribe,
		};
	},
} as const;
