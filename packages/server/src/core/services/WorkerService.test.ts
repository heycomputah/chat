import { WorkerService } from "#server/core/services/WorkerService.ts";

describe("WorkerService", () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it("keeps ticking after rejected and thrown runs, until stopped", async () => {
		const next = vi
			.fn<() => Promise<void>>()
			.mockRejectedValueOnce(new Error("rejected"))
			.mockImplementationOnce(() => {
				throw new Error("thrown");
			})
			.mockResolvedValue();
		const stop = WorkerService.start({ name: "test", next, interval: 10 });
		await vi.advanceTimersByTimeAsync(35);
		expect(next).toHaveBeenCalledTimes(4);
		stop();
		await vi.advanceTimersByTimeAsync(50);
		expect(next).toHaveBeenCalledTimes(4);
	});

	it("runs each worker on its own, never overlapping itself", async () => {
		const stuck = vi.fn(() => new Promise<void>(() => {}));
		const healthy = vi.fn(async () => {});
		const stops = [stuck, healthy].map((next) =>
			WorkerService.start({ name: "test", next, interval: 10 }),
		);
		await vi.advanceTimersByTimeAsync(25);
		expect(stuck).toHaveBeenCalledTimes(1);
		expect(healthy).toHaveBeenCalledTimes(3);
		for (const stop of stops) stop();
	});
});
