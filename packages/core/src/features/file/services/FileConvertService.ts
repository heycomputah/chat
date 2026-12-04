import {
	autoFfmpeg,
	type ContextPart,
	type Converter,
	createCache,
	createConverter,
	type Ffmpeg,
	type Format,
	Formats,
	type TokenProfile,
	Tokens,
} from "@computah/files";
import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import type { zDataPart, zFilePart } from "#core/features/data/types/part.ts";
import { FileUtils } from "#core/features/file/utils/FileUtils.ts";

/**
 * FileConvertService — a file, as parts a given model can read, and what
 * those parts cost it.
 *
 * A model is described by a {@link FileProfile}: the formats it takes
 * natively, and how it prices what it is sent. A file in one of its formats
 * goes through untouched (an image only scaled down to the largest the model
 * reads); anything else is converted by `@computah/files`: documents to
 * Markdown, images to a format the model takes (HEIC → PNG, say), video to
 * frames and captions, audio to spectrograms, and text to its text.
 *
 * Conversions are kept by a digest of the file's bytes, in one cache every
 * converter shares, so a file is converted once however many steps, models
 * or token estimates read it. Measuring never converts what the model takes
 * as it is: an image is priced from its header, a clip from its length.
 *
 * One ffmpeg is shared by every converter: the runtime's own (`setFfmpeg`),
 * else the first available of a native one and WebAssembly.
 */

/** How a model reads files: what it takes as it is, and what it costs. */
export type FileProfile = {
	formats: readonly Format[];
	/**
	 * Its `maxDimension` is also the longest edge an image is sent at:
	 * anything larger the model would only scale down itself.
	 */
	tokens: TokenProfile;
};

/**
 * Formats for a model whose image formats aren't known exactly: PNG, which
 * every model that takes images reads, and every ffmpeg can write.
 */
const UNKNOWN_IMAGES = ["image/png"] as const satisfies Format[];

/** The characters per token the rest of the estimate counts text at. */
const CHARS_PER_TOKEN = 3.5;

/**
 * For a model nothing is known about: images as Anthropic's earlier models
 * take them (1568px, ~1.15 MP), the most any common family charges for one.
 */
const DEFAULT_PROFILE: FileProfile = { formats: [], tokens: {} };

let ffmpeg: Ffmpeg | undefined;
const converters = new Map<string, Converter>();
const cache = createCache();

const getConverter = (profile: FileProfile) => {
	const maxDimension = Tokens.profile(profile.tokens).maxDimension;
	const key = `${profile.formats.join(",")}|${maxDimension}`;
	let converter = converters.get(key);
	if (!converter) {
		converter = createConverter({
			formats: profile.formats,
			ffmpeg: FileConvertService.getFfmpeg(),
			media: { transcode: { maxDimension } },
			cache,
		});
		converters.set(key, converter);
	}
	return converter;
};

/** A provider's own reference (a YouTube link, say) rather than bytes. */
const isReference = (data: string) => /^[a-z][a-z\d+.-]*:\/\//i.test(data);

const getInput = (part: zFilePart) => ({
	data: FileUtils.getBufferFromBytes(part),
	...(part.name ? { name: part.name } : {}),
	mediaType: part.mime,
});

const toDataParts = (part: zFilePart, parts: ContextPart[]): zDataPart[] =>
	parts.map((converted, index): zDataPart => {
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

const convert = async ({
	part,
	profile,
}: {
	part: zFilePart;
	profile: FileProfile;
}): Promise<zDataPart[]> => {
	try {
		const parts = await getConverter(profile).convert(getInput(part));
		return toDataParts(part, parts);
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

/**
 * What a file is guessed to cost where it could not be measured: an image
 * as much as a model charges for its largest, anything else by its size.
 */
const getTokensGuessed = (part: zFilePart) => {
	if (part.mime.startsWith("image/")) return 1_600;
	return Math.ceil((part.data.length * 3) / 4 / CHARS_PER_TOKEN);
};

export const FileConvertService = {
	unknownImages: UNKNOWN_IMAGES,
	defaultProfile: DEFAULT_PROFILE,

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
	 * `part` as parts a model of `profile` reads: itself when it already is
	 * one, otherwise what it converts to.
	 */
	toParts: async ({
		part,
		profile = DEFAULT_PROFILE,
	}: {
		part: zFilePart;
		profile?: FileProfile;
	}): Promise<zDataPart[]> => {
		if (isReference(part.data)) return [part];
		// Images the model takes still go through, to be held to its largest.
		const supported = Formats.supports(profile.formats, part.mime);
		if (supported && !part.mime.startsWith("image/")) return [part];
		const parts = await convert({ part, profile });
		// One the model takes as it is but that couldn't be resized goes as it is.
		return supported && !parts.some((converted) => converted.type === "file")
			? [part]
			: parts;
	},

	/**
	 * The tokens `part` costs a model of `profile`, once converted for it:
	 * an image by its pixels, sound and video by their length, a document
	 * by its pages or its text. What can be measured without converting is.
	 */
	getTokens: async ({
		part,
		profile = DEFAULT_PROFILE,
	}: {
		part: zFilePart;
		profile?: FileProfile;
	}): Promise<number> => {
		if (isReference(part.data)) return getTokensGuessed(part);
		try {
			const measures = await getConverter(profile).measure(getInput(part));
			return Tokens.count(measures, {
				charsPerToken: CHARS_PER_TOKEN,
				...profile.tokens,
			});
		} catch (error) {
			console.warn(
				`[FileConvertService] could not measure ${part.name ?? part.mime}`,
				error,
			);
			return getTokensGuessed(part);
		}
	},
} as const;
