import {
	autoFfmpeg,
	type Converter,
	createConverter,
	type Ffmpeg,
	type Format,
	Formats,
} from "@computah/files";
import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import type { zDataPart, zFilePart } from "#core/features/data/types/part.ts";
import { FileUtils } from "#core/features/file/utils/FileUtils.ts";

/**
 * FileConvertService — a file, as parts a given model can read.
 *
 * A model is described by the formats it takes natively. A file in one of
 * them goes through untouched; anything else is converted by
 * `@computah/files`: documents to Markdown, images to a format the model
 * takes (HEIC → PNG, say), video to frames and captions, audio to
 * spectrograms, and text to its text.
 *
 * Messages are turned into model input again on every step of a
 * generation, and converting a video is not free, so results are kept per
 * part and format set. One ffmpeg is shared by every converter: the
 * runtime's own (`setFfmpeg`), else the first available of a native one and
 * WebAssembly.
 */

/**
 * Formats for a model whose image formats aren't known exactly: PNG, which
 * every model that takes images reads, and every ffmpeg can write.
 */
const UNKNOWN_IMAGES = ["image/png"] as const satisfies Format[];

/**
 * The longest edge, in pixels, of an image sent to a model. Anthropic scales
 * anything past 1568px down itself (and rejects very large images outright),
 * OpenAI's high detail tiles to 768px on the short side, and Gemini tiles at
 * 768px, so a larger image only costs upload size, never detail.
 */
const MAX_IMAGE_DIMENSION = 1568;

/** Conversions held in memory: a chat's attachments, across its steps. */
const MAX_CACHED = 32;

let ffmpeg: Ffmpeg | undefined;
const converters = new Map<string, Converter>();
const cache = new Map<string, Promise<zDataPart[]>>();

const getConverter = (formats: readonly Format[]) => {
	const key = formats.join(",");
	let converter = converters.get(key);
	if (!converter) {
		converter = createConverter({
			formats,
			ffmpeg: FileConvertService.getFfmpeg(),
			media: { transcode: { maxDimension: MAX_IMAGE_DIMENSION } },
		});
		converters.set(key, converter);
	}
	return converter;
};

/** A provider's own reference (a YouTube link, say) rather than bytes. */
const isReference = (data: string) => /^[a-z][a-z\d+.-]*:\/\//i.test(data);

const convert = async ({
	part,
	formats,
}: {
	part: zFilePart;
	formats: readonly Format[];
}): Promise<zDataPart[]> => {
	try {
		const parts = await getConverter(formats).convert({
			data: FileUtils.getBufferFromBytes(part),
			name: part.name,
			mediaType: part.mime,
		});
		return parts.map((converted, index): zDataPart => {
			const id = index ? CommonUtils.getRandomId() : part.id;
			if (converted.type === "text")
				return { id, type: "text", value: converted.text };
			const data = converted.data;
			return {
				id,
				type: "file",
				name: converted.filename,
				mime: converted.mediaType,
				data:
					typeof data === "object" && "type" in data && data.type === "data"
						? typeof data.data === "string"
							? data.data
							: FileUtils.getBase64FromBytes({
									data: new Uint8Array(data.data as ArrayBufferLike),
								})
						: part.data,
			};
		});
	} catch (error) {
		console.warn(
			`[FileConvertService] could not convert ${part.name ?? part.mime}`,
			error,
		);
		return [
			{
				id: part.id,
				type: "text",
				value: `[Unsupported file: ${part.name ?? part.mime}]`,
			},
		];
	}
};

export const FileConvertService = {
	unknownImages: UNKNOWN_IMAGES,

	/** The ffmpeg conversions run on. */
	getFfmpeg: (): Ffmpeg => {
		ffmpeg ??= autoFfmpeg();
		return ffmpeg;
	},

	/**
	 * Runs conversions on `next` from now on: the desktop app's main process,
	 * say, where the default would only find WebAssembly.
	 */
	setFfmpeg: (next: Ffmpeg) => {
		ffmpeg = next;
		converters.clear();
		cache.clear();
	},

	/**
	 * Forgets the conversions kept, so the next are made again: after an
	 * ffmpeg is installed, what it could not convert before it now can.
	 */
	clear: () => {
		cache.clear();
	},

	/** Whether a model that takes `formats` takes a file of `mime` as it is. */
	supports: (formats: readonly Format[], mime: string) =>
		Formats.supports(formats, mime),

	/**
	 * `part` as parts a model that takes `formats` reads: itself when it
	 * already is one, otherwise what it converts to.
	 */
	toParts: async ({
		part,
		formats,
	}: {
		part: zFilePart;
		formats: readonly Format[];
	}): Promise<zDataPart[]> => {
		if (isReference(part.data)) return [part];
		// Images the model takes still go through, to be held to `MAX_IMAGE_DIMENSION`.
		const supported = Formats.supports(formats, part.mime);
		if (supported && !part.mime.startsWith("image/")) return [part];

		const key = [formats.join(","), part.id, part.mime, part.data.length].join(
			"|",
		);
		let result = cache.get(key);
		if (result) {
			// Re-inserted so the least recently used conversion is the one dropped.
			cache.delete(key);
		} else {
			result = convert({ part, formats }).then((parts) =>
				// One the model takes as it is but that couldn't be resized goes as it is.
				supported && !parts.some((converted) => converted.type === "file")
					? [part]
					: parts,
			);
		}
		cache.set(key, result);
		if (cache.size > MAX_CACHED) {
			const oldest = cache.keys().next();
			if (!oldest.done) cache.delete(oldest.value);
		}
		return await result;
	},
} as const;
