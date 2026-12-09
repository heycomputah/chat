import { LaunchUtils } from "#core/features/tool/utils/LaunchUtils.ts";

describe("LaunchUtils", () => {
	const running = {
		...LaunchUtils.idle("a"),
		state: "running" as const,
		pid: 10,
		startedAt: 0,
		ports: [5173, 3000],
		cpu: 2.14,
		memory: 120 * 1024 * 1024,
		processes: 3,
	};

	it("reads a project's launches and never the user's", () => {
		const launch = { id: "a", name: "dev", script: "pnpm dev" };
		expect(LaunchUtils.of({ settings: { launches: [launch] } })).toEqual([
			launch,
		]);
		expect(LaunchUtils.of(null)).toEqual([]);
		expect(LaunchUtils.find({ launches: [launch], name: " DEV " })?.id).toBe(
			"a",
		);
	});

	it("writes a launch on one line and reads it back", () => {
		expect(LaunchUtils.parse("dev: pnpm dev:web")).toEqual({
			name: "dev",
			script: "pnpm dev:web",
			signalTarget: "",
		});
		// No `: ` means no name: the script names itself.
		expect(LaunchUtils.parse("pnpm dev:web")).toEqual({
			name: "pnpm dev:web",
			script: "pnpm dev:web",
			signalTarget: "",
		});
		expect(
			LaunchUtils.parse(
				"app: flutter run -d macos # signal: flutter_tools\\.snapshot run",
			),
		).toEqual({
			name: "app",
			script: "flutter run -d macos",
			signalTarget: "flutter_tools\\.snapshot run",
		});
		expect(LaunchUtils.parse("  ")).toBeNull();
		for (const text of [
			"dev: pnpm dev:web",
			"pnpm dev",
			"app: flutter run # signal: flutter_tools",
		]) {
			const parsed = LaunchUtils.parse(text);
			expect(parsed && LaunchUtils.format(parsed)).toBe(text);
		}
	});

	it("sums up a running launch", () => {
		expect(LaunchUtils.details(running, 125_000)).toEqual([
			"2m 5s",
			":5173 :3000",
			"2.1% CPU",
			"120 MB",
		]);
		expect(LaunchUtils.details(LaunchUtils.idle("a"))).toEqual([]);
	});

	it("tells a crash from a clean finish", () => {
		const ended = { ...LaunchUtils.idle("a"), state: "exited" as const };
		expect(LaunchUtils.label({ ...ended, code: 0 })).toBe("finished");
		expect(LaunchUtils.label({ ...ended, code: 1 })).toBe("crashed (exit 1)");
		expect(LaunchUtils.label({ ...ended, signal: "SIGKILL" })).toBe(
			"crashed (SIGKILL)",
		);
	});

	it("describes a status for the model without ids or epochs", () => {
		const launch = { id: "a", name: "dev", script: "pnpm dev" };
		const described = LaunchUtils.describe({
			launch,
			status: running,
			now: 4_330_000,
		});
		expect(described).toMatchObject({
			name: "dev",
			state: "running",
			uptime: "1h 12m",
			ports: [5173, 3000],
			cpu: "2.1%",
			memory: "120 MB",
		});
		expect(JSON.stringify(described)).not.toContain('"a"');
	});

	describe("findSignalTarget", () => {
		const SDK = "/Users/me/flutter/bin/cache";
		const DART = `${SDK}/dart-sdk/bin/dart`;
		// `flutter run` under `sh -c`, beside an IDE's daemon from the same SDK.
		const processes = [
			{ pid: 1, ppid: 0, pgid: 1, command: "/sbin/launchd" },
			{
				pid: 50,
				ppid: 1,
				pgid: 50,
				command: `${DART} ${SDK}/flutter_tools.snapshot daemon`,
			},
			{
				pid: 100,
				ppid: 1,
				pgid: 100,
				command: "/bin/sh -c cd app && flutter run -d macos",
			},
			{
				pid: 101,
				ppid: 100,
				pgid: 100,
				command: `${DART} --packages=x ${SDK}/flutter_tools.snapshot run -d macos`,
			},
			{
				pid: 102,
				ppid: 101,
				pgid: 100,
				command: `${SDK}/dart-sdk/bin/dartaotruntime ${SDK}/artifacts/engine/darwin-x64/frontend_server_aot.dart.snapshot --sdk-root ${SDK}/flutter_patched_sdk/`,
			},
			{
				pid: 103,
				ppid: 101,
				pgid: 100,
				command: `${DART} devtools --machine`,
			},
			{
				pid: 104,
				ppid: 101,
				pgid: 104,
				command:
					"/Users/me/app/build/macos/Build/Products/Debug/app.app/Contents/MacOS/app",
			},
		];
		const find = (pattern: string, list = processes) =>
			LaunchUtils.findSignalTarget({
				processes: list,
				root: 100,
				pattern,
				wrapper: "/bin/sh -c",
			}).pid;

		it("hits the one process meant, never the shell or another launch's", () => {
			expect(find("flutter_tools\\.snapshot run")).toBe(101);
			// The shell's command line holds the script, and the daemon matches too.
			expect(find("flutter")).toBe(101);
			expect(find("flutter_tools")).toBe(101);
			// Started under the launch, though in a group of its own.
			expect(find("MacOS/app$")).toBe(104);
		});

		it("takes the outermost of nested matches", () => {
			expect(find("dart")).toBe(101);
		});

		it("targets the root once its shell has exec'd into the program", () => {
			const exec = processes
				.filter((process) => process.pid !== 101)
				.map((process) =>
					process.pid === 100
						? {
								...process,
								command: `${DART} ${SDK}/flutter_tools.snapshot run`,
							}
						: process.ppid === 101
							? { ...process, ppid: 100 }
							: process,
				);
			expect(find("flutter_tools", exec)).toBe(100);
		});

		it("refuses to guess between separate matches, or when nothing matches", () => {
			const twice = [
				...processes,
				{
					pid: 200,
					ppid: 100,
					pgid: 100,
					command: `${DART} ${SDK}/flutter_tools.snapshot run -d chrome`,
				},
			];
			expect(() => find("flutter_tools", twice)).toThrow(
				/matches 2 separate processes[\s\S]*101:[\s\S]*200:/,
			);
			expect(() => find("vite")).toThrow(/No process[\s\S]*102:/);
		});
	});

	it("formats sizes and keeps the end of output", () => {
		expect(LaunchUtils.formatBytes(900)).toBe("900 B");
		expect(LaunchUtils.formatBytes(1536)).toBe("1.5 KB");
		expect(LaunchUtils.formatBytes(3 * 1024 ** 3)).toBe("3.0 GB");
		expect(LaunchUtils.tail("a\nb\nc\n", 2)).toBe("b\nc");
		expect(LaunchUtils.stripAnsi("\x1b[32mready\x1b[0m\r\x1b[2Kdone")).toBe(
			"ready\ndone",
		);
	});
});
