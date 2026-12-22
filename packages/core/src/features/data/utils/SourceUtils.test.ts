import type { Source } from "#core/features/data/utils/SourceUtils.ts";
import { SourceUtils } from "#core/features/data/utils/SourceUtils.ts";
import { search_chats } from "#core/features/tool/tools/memories/search_chats.ts";
import { glob_files } from "#core/features/tool/tools/shell/glob_files.ts";
import type { Toolset } from "#core/features/tool/types/tool.ts";

const file = (key: string): Source => ({
	key,
	type: "file",
	value: { path: key, directory: false },
});

const web = (url: string, title?: string): Source => ({
	key: url,
	type: "web",
	value: { url, title, content: "Example page content." },
});

const chat = (
	id: string,
	title = "Project Chat",
	aliases?: string[],
): Source => ({
	key: id,
	...(aliases ? { aliases } : {}),
	type: "chat",
	value: { id, title },
});

const toolset = (name: string, tools: { name: string }[]): Toolset<any> =>
	({ name, tools }) as Toolset<any>;

describe("SourceUtils", () => {
	const sources = [
		file("/notes/project plan.md"),
		file("/notes/project status.md"),
		file("/Users/x/Desktop/File 1.txt"),
		file("/Users/x/Desktop/File 2.txt"),
		file("alpha123"),
		file("beta456"),
	];

	it("prefers a complete key containing spaces", () => {
		expect(
			SourceUtils.matchKeys({ sources, keys: "/notes/project plan.md" }),
		).toEqual(["/notes/project plan.md"]);
		expect(
			SourceUtils.matchKeys({ sources, keys: "/Users/x/Desktop/File 1.txt" }),
		).toEqual(["/Users/x/Desktop/File 1.txt"]);
	});

	it("matches multiple paths with spaces greedily without splitting words", () => {
		expect(
			SourceUtils.matchKeys({
				sources,
				keys: "/Users/x/Desktop/File 1.txt /Users/x/Desktop/File 2.txt",
			}),
		).toEqual(["/Users/x/Desktop/File 1.txt", "/Users/x/Desktop/File 2.txt"]);
	});

	it("preserves consecutive spaces inside a matched path", () => {
		const doubleSpace = file("/Users/x/Desktop/File  1.txt");
		expect(
			SourceUtils.matchKeys({
				sources: [doubleSpace, file("beta456")],
				keys: "/Users/x/Desktop/File  1.txt beta456",
			}),
		).toEqual(["/Users/x/Desktop/File  1.txt", "beta456"]);
	});

	it("prefers the longest matching key when one key is a prefix of another", () => {
		expect(
			SourceUtils.matchKeys({
				sources: [file("/notes/project"), file("/notes/project plan.md")],
				keys: "/notes/project plan.md",
			}),
		).toEqual(["/notes/project plan.md"]);
	});

	it("fuzzy matches the complete key before splitting it", () => {
		expect(
			SourceUtils.matchKeys({ sources, keys: "/notes/project plam.md" }),
		).toEqual(["/notes/project plan.md"]);
	});

	it("does not let a fuzzy match on a long key swallow trailing citations", () => {
		const longPath = file("/Users/x/Desktop/Very Long Project File Name.txt");
		expect(
			SourceUtils.matchKeys({
				sources: [longPath, file("abc")],
				keys: "/Users/x/Desktop/Very Long Project File Name.txt abc",
			}),
		).toEqual(["/Users/x/Desktop/Very Long Project File Name.txt", "abc"]);
	});

	it("tries the entire string before treating punctuation as separators", () => {
		const punctuationSource = file("/notes/plan, final.md");
		expect(
			SourceUtils.matchKeys({
				sources: [...sources, punctuationSource],
				keys: "/notes/plan, final.md",
			}),
		).toEqual(["/notes/plan, final.md"]);
	});

	it("greedily matches keys containing commas alongside other keys", () => {
		const punctuationSource = file("/notes/plan, final.md");
		expect(
			SourceUtils.matchKeys({
				sources: [...sources, punctuationSource],
				keys: "/notes/plan, final.md, beta456",
			}),
		).toEqual(["/notes/plan, final.md", "beta456"]);
	});

	it("falls back to multiple whitespace-separated keys", () => {
		expect(
			SourceUtils.matchKeys({ sources, keys: "alpha123 beta456" }),
		).toEqual(["alpha123", "beta456"]);
	});

	it("consumes the longest matching spans among multiple keys", () => {
		expect(
			SourceUtils.matchKeys({
				sources,
				keys: "/notes/project plan.md beta456",
			}),
		).toEqual(["/notes/project plan.md", "beta456"]);
	});

	it("keeps unknown pieces so callers can render missing sources", () => {
		expect(
			SourceUtils.matchKeys({ sources, keys: "unknown alpha123; missing" }),
		).toEqual(["unknown", "alpha123", "missing"]);
	});

	it("drops source prefixes and URL schemes when matching", () => {
		const chatSource = chat("r5r7xyyy2jdg", "Design Notes", ["msg_99887766"]);
		const webSource = web("https://example.com/docs/guide", "Guide");
		const windowsFile = file("C:\\Users\\x\\Desktop\\File 1.txt");
		const all = [...sources, chatSource, webSource, windowsFile];

		expect(
			SourceUtils.matchKeys({ sources: all, keys: "chat:r5r7xyyy2jdg" }),
		).toEqual(["r5r7xyyy2jdg"]);
		expect(
			SourceUtils.matchKeys({ sources: all, keys: "chat_id:r5r7xyyy2jdg" }),
		).toEqual(["r5r7xyyy2jdg"]);
		expect(
			SourceUtils.matchKeys({ sources: all, keys: "message:msg_99887766" }),
		).toEqual(["r5r7xyyy2jdg"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "file:///Users/x/Desktop/File 1.txt",
			}),
		).toEqual(["/Users/x/Desktop/File 1.txt"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "file:///Users/x/Desktop/File%201.txt",
			}),
		).toEqual(["/Users/x/Desktop/File 1.txt"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "file://localhost/Users/x/Desktop/File 1.txt",
			}),
		).toEqual(["/Users/x/Desktop/File 1.txt"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "file:/Users/x/Desktop/File 1.txt",
			}),
		).toEqual(["/Users/x/Desktop/File 1.txt"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "file:///C:/Users/x/Desktop/File 1.txt",
			}),
		).toEqual(["C:\\Users\\x\\Desktop\\File 1.txt"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "http://example.com/docs/guide/",
			}),
		).toEqual(["https://example.com/docs/guide"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "web:https://www.example.com/docs/guide",
			}),
		).toEqual(["https://example.com/docs/guide"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "example.com/docs/guide",
			}),
		).toEqual(["https://example.com/docs/guide"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "custom+proto://example.com/docs/guide",
			}),
		).toEqual(["https://example.com/docs/guide"]);
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "file:///Users/x/Desktop/File 1.txt chat:r5r7xyyy2jdg http://example.com/docs/guide",
			}),
		).toEqual([
			"/Users/x/Desktop/File 1.txt",
			"r5r7xyyy2jdg",
			"https://example.com/docs/guide",
		]);
	});

	it("does not worsen false positives when dropping prefixes and schemes", () => {
		const shortUrl = web("https://a.io", "A");
		const localhostUrl = web("http://localhost:3000/api", "Local");
		const wwwFile = file("www.txt");
		const all = [shortUrl, localhostUrl, wwwFile, file("alpha123")];

		// Prefix-only strings never match anything.
		expect(
			SourceUtils.getDisplay({ sources: all, key: "chat:", text: "" }).type,
		).toBe("unknown");
		expect(
			SourceUtils.getDisplay({ sources: all, key: "https://", text: "" }).type,
		).toBe("unknown");

		// Stripping https:// makes short URLs stricter, not looser.
		expect(
			SourceUtils.getDisplay({
				sources: all,
				key: "https://b.io",
				text: "",
			}).type,
		).toBe("unknown");

		// Non-prefix colons like localhost:3000 and unknown prefixes are preserved.
		expect(
			SourceUtils.matchKeys({
				sources: all,
				keys: "localhost:3000/api",
			}),
		).toEqual(["http://localhost:3000/api"]);
		expect(
			SourceUtils.getDisplay({
				sources: all,
				key: "3000/api",
				text: "",
			}).type,
		).toBe("unknown");
		expect(
			SourceUtils.getDisplay({
				sources: all,
				key: "foo:alpha123",
				text: "",
			}).type,
		).toBe("unknown");

		// Filenames starting with www. are not mangled.
		expect(
			SourceUtils.getDisplay({ sources: all, key: "txt", text: "" }).type,
		).toBe("unknown");
		expect(SourceUtils.matchKeys({ sources: all, keys: "www.txt" })).toEqual([
			"www.txt",
		]);

		// Type hints break ties when two sources share a stripped key.
		const chatDup = chat("same_key_123", "A Chat");
		const fileDup = file("same_key_123");
		expect(
			SourceUtils.getDisplay({
				sources: [fileDup, chatDup],
				key: "chat:same_key_123",
				text: "",
			}).type,
		).toBe("chat");
		expect(
			SourceUtils.getDisplay({
				sources: [chatDup, fileDup],
				key: "file:same_key_123",
				text: "",
			}).type,
		).toBe("file");
	});

	it("expands a cited call ID (including prefixed forms) to the sources the call produced", () => {
		const produced: Source[] = [
			{ ...file("/a.md"), call: "toolu_01search" },
			{ ...file("/b.md"), call: "toolu_01search" },
		];
		expect(
			SourceUtils.matchKeys({
				sources: [...sources, ...produced],
				keys: "toolu_01search alpha123 /a.md",
			}),
		).toEqual(["/a.md", "/b.md", "alpha123"]);
		expect(
			SourceUtils.matchKeys({
				sources: [...sources, ...produced],
				keys: "tool:toolu_01search",
			}),
		).toEqual(["/a.md", "/b.md"]);
		expect(
			SourceUtils.matchKeys({
				sources: [...sources, ...produced],
				keys: "tool_call:toolu_01search alpha123",
			}),
		).toEqual(["/a.md", "/b.md", "alpha123"]);
	});

	it("extracts chat sources from search_chats tool results and deduplicates by chat", () => {
		const toolsets = [toolset("memories", [search_chats])];
		const found = SourceUtils.find({
			message: {
				data: [
					[
						{
							id: "call_search_chats",
							type: "toolCall",
							name: search_chats.name,
							input: { query: "database" },
						},
						{
							id: "call_search_chats",
							type: "toolResult",
							name: search_chats.name,
							output: [
								{
									id: "out_1",
									type: "json",
									value: {
										id: "msg_1",
										chat_id: "chat_abc123",
										chat_title: "DB Migration",
										author: "USER",
										snippet: "We migrated to Postgres.",
										created_at: new Date(),
									},
								},
								{
									id: "out_2",
									type: "json",
									value: {
										id: "msg_2",
										chat_id: "chat_abc123",
										chat_title: "DB Migration",
										author: "MODEL",
										snippet: "Migration complete.",
										created_at: new Date(),
									},
								},
								{
									id: "out_3",
									type: "json",
									value: {
										id: "msg_3",
										chat_id: "chat_def456",
										chat_title: null,
										author: "USER",
										snippet: "Untitled notes.",
										created_at: new Date(),
									},
								},
							],
						},
					],
				],
			},
			toolsets,
		});

		expect(found).toEqual([
			{
				key: "chat_abc123",
				call: "call_search_chats",
				aliases: ["msg_1", "msg_2"],
				type: "chat",
				value: { id: "chat_abc123", title: "DB Migration" },
			},
			{
				key: "chat_def456",
				call: "call_search_chats",
				aliases: ["msg_3"],
				type: "chat",
				value: { id: "chat_def456", title: "Untitled chat" },
			},
		]);

		expect(
			SourceUtils.matchKeys({
				sources: found,
				keys: "chat:chat_abc123 msg_2 chat_def456",
			}),
		).toEqual(["chat_abc123", "chat_def456"]);
		expect(
			SourceUtils.matchKeys({
				sources: found,
				keys: "tool:call_search_chats",
			}),
		).toEqual(["chat_abc123", "chat_def456"]);
		expect(
			SourceUtils.getDisplay({
				sources: found,
				key: "chat_abc123",
				text: "",
			}),
		).toMatchObject({
			type: "chat",
			emoji: "💬",
			title: "DB Migration",
		});
	});

	it("extracts chat and file sources from @ attachments and glob_files", () => {
		const toolsets = [toolset("shell", [glob_files])];
		const found = SourceUtils.find({
			message: {
				data: [
					[
						{
							id: "att_chat",
							type: "attachment",
							source: "chat:chat_attached1",
							label: "Short title…",
							content: {
								type: "chat",
								title: "Full Attached Chat Title",
								transcript: "User: hi",
							},
						},
						{
							id: "att_file",
							type: "attachment",
							source: "/Users/x/Desktop/File 1.txt",
							label: "File 1.txt",
							content: {
								type: "file",
								mime: "text/plain",
								data: "aGVsbG8=",
							},
						},
						{
							id: "att_dir",
							type: "attachment",
							source: "/Users/x/Desktop/My Folder",
							label: "My Folder",
							content: {
								type: "directory",
								items: [],
							},
						},
						{
							id: "call_glob",
							type: "toolCall",
							name: glob_files.name,
							input: { path: "/Users/x/Desktop", pattern: "*.txt" },
						},
						{
							id: "call_glob",
							type: "toolResult",
							name: glob_files.name,
							output: [
								{
									id: "out_glob",
									type: "json",
									value: "/Users/x/Desktop/File 2.txt",
								},
							],
						},
					],
				],
			},
			toolsets,
		});

		expect(
			SourceUtils.matchKeys({
				sources: found,
				keys: "chat:chat_attached1 /Users/x/Desktop/File 1.txt /Users/x/Desktop/My Folder /Users/x/Desktop/File 2.txt",
			}),
		).toEqual([
			"chat_attached1",
			"/Users/x/Desktop/File 1.txt",
			"/Users/x/Desktop/My Folder",
			"/Users/x/Desktop/File 2.txt",
		]);
		expect(
			SourceUtils.getDisplay({
				sources: found,
				key: "chat:chat_attached1",
				text: "",
			}),
		).toMatchObject({
			type: "chat",
			emoji: "💬",
			title: "Full Attached Chat Title",
		});
	});

	it("falls back to the tool call for a call without supported results", () => {
		const found = SourceUtils.find({
			message: {
				data: [
					[
						{
							id: "call_1",
							type: "toolCall",
							name: "lookup_weather",
							input: { city: "Paris" },
						},
						{
							id: "call_1",
							type: "toolResult",
							name: "lookup_weather",
							output: [{ id: "out_1", type: "text", value: "Sunny" }],
						},
					],
				],
			},
			toolsets: [],
		});
		expect(found).toEqual([
			{
				key: "call_1",
				call: "call_1",
				type: "toolCall",
				value: { id: "call_1", title: "Used lookup_weather", error: false },
			},
		]);
		expect(
			SourceUtils.getDisplay({ sources: found, key: "call_1", text: "" }),
		).toMatchObject({ type: "toolCall", emoji: "🔧" });
		expect(
			SourceUtils.getDisplay({ sources: found, key: "tool:call_1", text: "" }),
		).toMatchObject({ type: "toolCall", emoji: "🔧" });
	});
});
