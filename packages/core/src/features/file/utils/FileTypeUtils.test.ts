import { FileTypeUtils } from "#core/features/file/utils/FileTypeUtils.ts";

describe("FileTypeUtils", () => {
	it("detects common mime types from extensions", async () => {
		expect(await FileTypeUtils.getMime({ path: ["~", ".zshrc"] })).toEqual(
			"text/x-shellscript",
		);
		expect(FileTypeUtils.getMimeSync({ path: "src/App.tsx" })).toEqual(
			"text/typescript",
		);
	});

	it("tells audio and video apart from what only sounds like them", () => {
		const media = (path: string) =>
			FileTypeUtils.getMedia(FileTypeUtils.getMimeSync({ path }));
		expect(media("song.MP3")).toEqual("audio");
		expect(media("clip.mp4")).toEqual("video");
		expect(media("playlist.m3u")).toBeUndefined();
		expect(media("module.ts")).toBeUndefined();
		expect(media("notes.txt")).toBeUndefined();
	});

	it("chooses common extensions from mime types", async () => {
		expect(FileTypeUtils.getExtension({ mime: "text/x-shellscript" })).toEqual(
			"bash",
		);
		expect(
			FileTypeUtils.getExtension({
				path: "C:\\Users\\Name\\Desktop\\image.jpeg",
			}),
		).toEqual("jpg");
	});
});
