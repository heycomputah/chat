/** How long a worker rests between runs. */
const INTERVAL_MS = 5 * 1000;

/**
 * Background workers. Each runs on a loop of its own, so a slow or failing one
 * neither holds up nor stops the others.
 */
export const WorkerService = {
	/**
	 * Runs `next` now, and again `interval` ms after every run ends, however it
	 * ended. Returns a stop, which lets a run in progress finish.
	 */
	start: ({
		name,
		next,
		interval = INTERVAL_MS,
	}: {
		name: string;
		next: () => Promise<unknown>;
		interval?: number;
	}) => {
		let timer: ReturnType<typeof setTimeout> | undefined;
		let stopped = false;
		const tick = async () => {
			try {
				await next();
			} catch (error) {
				console.error(`[WorkerService] ${name} failed:`, error);
			} finally {
				if (!stopped) timer = setTimeout(() => void tick(), interval);
			}
		};
		void tick();
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	},
} as const;
