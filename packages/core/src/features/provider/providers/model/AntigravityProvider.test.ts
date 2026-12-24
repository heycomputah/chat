import type {
	AntigravityHost,
	AntigravityStatus,
} from "@computah/agents/antigravity";
import type { TextStreamPart } from "ai";
import { createAntigravityProvider } from "#core/features/provider/providers/model/AntigravityProvider.ts";
import { mockConfig, mockUser } from "#core/tests.ts";

const create = (status: Partial<AntigravityStatus> = {}) =>
	createAntigravityProvider({
		status: async () => ({ installed: true, loggedIn: true, ...status }),
	} as AntigravityHost);

const user = mockUser();

const transform = (event: Record<string, unknown>) => {
	const provider = create();
	return provider.getEventTransformed?.({
		user,
		config: mockConfig(provider, "gemini-helium"),
		event: event as unknown as TextStreamPart<any>,
	});
};

const output = (toolName: string, value: unknown) =>
	(
		transform({
			type: "tool-result",
			toolCallId: "call",
			toolName,
			providerExecuted: true,
			output: value,
		}) as { value: { output: unknown[] } }[]
	)[0].value.output;

describe("AntigravityProvider", () => {
	it("says what is missing before it can be used", async () => {
		expect(
			await create({ installed: false }).getStatus({ user }),
		).toMatchObject({
			valid: false,
			error: expect.stringContaining("Install"),
		});
		expect(await create({ loggedIn: false }).getStatus({ user })).toMatchObject(
			{
				valid: false,
				error: expect.stringContaining("sign in"),
			},
		);
	});

	it("offers each family once, with its levels as an effort", async () => {
		const provider = create({
			models: [
				{ id: "gemini-helium-high" },
				{ id: "gemini-helium-low" },
				{ id: "other" },
			],
		});
		const status = await provider.getStatus({ user });
		expect(status.models.map((model) => model.name)).toEqual([
			"gemini-helium",
			"other",
		]);
		expect(status.models[0].args).toContainEqual({
			type: "list",
			name: "effort",
			values: ["low", "high"],
			default: "high",
		});
		expect(status.models[1].args.map((arg) => arg.name)).not.toContain(
			"effort",
		);

		const config = mockConfig(provider, "gemini-helium");
		expect(
			provider.getSdkOptions({ user, config, env: {}, folders: ["/a", "/b"] }),
		).toEqual({
			antigravity: {
				cwd: "/a",
				additionalDirectories: ["/b"],
				systemPromptPreset: null,
				builtinTools: [],
				effort: "high",
			},
		});
		expect(provider.runsTools?.({ config })).toBe(false);
		expect(provider.getSdkTools?.({ config })).toEqual({});

		const native = { ...config, args: { "native-mode": "auto" } };
		expect(
			provider.getSdkOptions({ user, config: native, env: {} }),
		).toMatchObject({
			antigravity: {
				systemPromptPreset: "antigravity",
				builtinTools: "antigravity",
				mode: "auto",
			},
		});
		expect(provider.runsTools?.({ config: native })).toBe(true);
		expect(provider.getSdkTools?.({ config: native })).toHaveProperty(
			"antigravity_write_file",
		);
	});

	it("returns a session's place as it was given, its turn's end included", () => {
		const provider = create();
		const config = mockConfig(provider, "gemini-helium");
		const metadata = {
			sessionId: "s",
			cursor: "1#2",
			messageId: "m",
			base: "b",
			profile: "{}",
		};
		const roundTrip = (extra: object) => {
			const signature = provider.getPartSignature?.({
				user,
				config,
				event: {
					type: "text-end",
					id: "t",
					providerMetadata: { antigravity: { ...metadata, ...extra } },
				} as unknown as TextStreamPart<any>,
			});
			return provider.getPartSignatureReturn?.({
				user,
				config,
				part: { type: "text", id: "t", value: "Hi", signature },
			});
		};
		expect(roundTrip({})).toEqual({ antigravity: metadata });
		expect(roundTrip({ turnEnd: true })).toEqual({
			antigravity: { ...metadata, turnEnd: true },
		});
	});

	it("reads native results as their Computah counterparts return them", () => {
		expect(
			output("antigravity_run_command", {
				output: "Command exited with code 1.\n\nCommand output:\nnope\r\n",
				exit_code: 1,
			}),
		).toMatchObject([
			{ type: "json", value: { stdout: "nope\r\n", stderr: "", code: 1 } },
		]);
		expect(
			output("antigravity_read_file", "Showing lines 1-1 of 1\nhello"),
		).toMatchObject([{ type: "json", value: { content: "hello" } }]);
		expect(
			output("antigravity_read_file", "Showing lines 2-3 of 9\na\nb"),
		).toMatchObject([
			{ type: "json", value: { content: "a\nb" } },
			{ type: "text", value: "Showing lines 2-3 of 9" },
		]);
		expect(output("antigravity_write_file", {})).toEqual([]);
	});

	it("settles a question at once, since the next message answers it", () => {
		const call = {
			toolCallId: "q",
			toolName: "antigravity_ask_question",
			providerExecuted: true,
		};
		expect(
			transform({ ...call, type: "tool-call", input: { questions: [] } }),
		).toMatchObject([
			{ type: "data", value: { type: "toolCall", id: "q" } },
			{ type: "data", value: { type: "toolResult", id: "q" } },
		]);
		expect(transform({ ...call, type: "tool-result", output: "" })).toEqual([]);
	});

	it("continues while a turn has more to stream", () => {
		const provider = create();
		const finish = (awaiting: string[]) =>
			[
				{
					type: "finish-step",
					providerMetadata: { antigravity: { sessionId: "s", awaiting } },
				},
			] as unknown as TextStreamPart<any>[];
		expect(provider.shouldContinue?.({ events: finish(["continue"]) })).toBe(
			true,
		);
		expect(provider.shouldContinue?.({ events: finish(["tools"]) })).toBe(
			false,
		);
	});
});
