import { unzipSync } from "fflate";
import sharp from "sharp";
import type { Enum } from "#core/core/services/PostgresService.ts";
import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import type { zUser } from "#core/features/data/types/user.ts";
import { FileTypeUtils } from "#core/features/file/utils/FileTypeUtils.ts";
import { PathUtils } from "#core/features/file/utils/PathUtils.ts";
import { UploadUtils } from "#server/features/upload/utils/UploadUtils.ts";
import { UsageService } from "#server/features/user/services/UsageService.ts";

/**
 * File preprocessing and upload handling.
 */
export const UploadFileService = {
	/**
	 * Unzip a zip file and upload its contents.
	 */
	uploadZip: async ({
		user,
		zip,
		kind,
		include,
		skipRoot,
		replaceName,
	}: {
		user: zUser;
		zip: [string, ArrayBufferLike][] | ArrayBufferLike;
		kind: Enum["UploadKind"];
		include?: (path: string) => boolean;
		skipRoot?: boolean;
		replaceName?: string;
	}) => {
		if (Array.isArray(zip)) zip = zip[0][1];

		const unzipped = unzipSync(new Uint8Array(zip));
		console.log(`unzipped ${Object.keys(unzipped).length} files`);

		const files = Object.entries(unzipped).filter(([path]) =>
			UploadUtils.shouldIncludeFile({ path: path, extras: false }),
		);

		return await UploadFileService.upload({
			user,
			kind,
			replaceName,
			files: files.map(([name, data]) => [
				name
					.split("/")
					.slice(skipRoot ? 1 : 0)
					.join("/"),
				data.buffer,
			]),
			include,
		});
	},

	/**
	 * Upload files, incrementally updating existing ones.
	 */
	upload: async ({
		user,
		files,
		kind,
		include,
		replaceName,
	}: {
		user: zUser;
		files: [string, ArrayBufferLike][];
		kind: Enum["UploadKind"];
		name?: string;
		include?: (path: string) => boolean;
		replaceName?: string;
	}) => {
		const existing = replaceName
			? (
					await globalThis.db.orm.public.Upload.where({
						userId: user.id,
						kind,
						name: replaceName,
					})
						.include("files")
						.all()
				)[0]
			: null;

		const paths = new Set<string>();
		const toCreate: { path: string[]; mime: string; data: Uint8Array }[] = [];
		const toUpdate: { id: string; data: Uint8Array; mime: string }[] = [];

		let name: string | undefined;
		let thumbnail: Uint8Array<ArrayBuffer> | undefined;

		for (let [path, content] of files) {
			path = path
				.replace(/\s/g, " ")
				.split("/")
				.filter((part) => part.trim().length)
				.join("/");

			if (include && !include(path)) {
				console.log(`skipping file ${path} because of include result`);
				continue;
			}

			if (
				!path.length ||
				path.endsWith("/") ||
				!Buffer.from(content).byteLength
			) {
				console.log(`skipping file ${path} because it is a directory`);
				continue;
			}

			console.log(`preprocessing file ${path}`);

			paths.add(path);

			const existingFile = existing?.files.find((file) =>
				PathUtils.equals([...file.path], path),
			);

			const preprocessed = await UploadFileService._preprocess({
				data: Buffer.from(content),
				filename: PathUtils.name({ path }),
			});
			if (!preprocessed) throw new Error(`Failed to preprocess file ${path}`);

			console.log(`preprocessed file ${path}:`, {
				...preprocessed,
				data: `${preprocessed.data.length} bytes`,
			});

			if (!existingFile) {
				toCreate.push({
					path: path.split("/"),
					mime: preprocessed.mime,
					data: preprocessed.data,
				});
			} else if (
				Buffer.compare(Buffer.from(existingFile.data), Buffer.from(content)) !==
				0
			) {
				toUpdate.push({
					id: existingFile.id,
					data: preprocessed.data,
					mime: preprocessed.mime,
				});
			}

			name ??= PathUtils.name({ path });
			thumbnail ??= preprocessed.thumbnail;
		}

		const toDelete =
			existing?.files
				.filter((file) => !paths.has(file.path.join("/")))
				.map((file) => file.id) ?? [];

		console.log(
			`${toCreate.length} to create, ${toUpdate.length} to update, ${toDelete.length} to delete`,
		);

		await UsageService.assertCanStore({
			user,
			bytes: () => {
				const removed = new Set([
					...toDelete,
					...toUpdate.map((file) => file.id),
				]);
				const freed =
					existing?.files.reduce(
						(sum, file) =>
							removed.has(file.id) ? sum + file.data.byteLength : sum,
						0,
					) ?? 0;
				const added = [...toCreate, ...toUpdate].reduce(
					(sum, file) => sum + file.data.byteLength,
					existing ? 0 : (thumbnail?.byteLength ?? 0),
				);
				return added - freed;
			},
		});

		const uploadId = existing?.id ?? CommonUtils.getRandomId();

		const upload = await globalThis.db.orm.public.Upload.where({
			id: uploadId,
		}).upsert({
			create: {
				id: uploadId,
				userId: user.id,
				name: replaceName ?? name ?? "",
				thumbnail,
				kind,
			},
			update: {
				createdAt: Temporal.Now.plainDateTimeISO("UTC"),
				kind,
			},
		});

		// TODO - no transaction due to timeouts
		await Promise.all([
			...toCreate.map((file) =>
				globalThis.db.orm.public.File.create({
					id: CommonUtils.getRandomId(),
					user: (_user) => _user.connect({ id: user.id }),
					upload: (_upload) => _upload.connect({ id: uploadId }),
					path: file.path,
					mime: file.mime,
					data: new Uint8Array(file.data),
				}),
			),
			...toUpdate.map((file) =>
				globalThis.db.orm.public.File.where({ id: file.id }).updateFirst({
					data: new Uint8Array(file.data),
					mime: file.mime,
				}),
			),
			...toDelete.map((id) =>
				globalThis.db.orm.public.File.where({ id }).deleteFirst(),
			),
		]);

		await globalThis.db.orm.public.File.where((file) =>
			file.id.in(toUpdate.map((f) => f.id)),
		).updateAndCount({ embedding: null });

		return upload;
	},

	/**
	 * Detect a file's type and, for an image, prepare a thumbnail.
	 *
	 * The file itself is stored exactly as it arrived. Documents used to be
	 * converted to markdown here, and images re-encoded as WebP, which meant
	 * the stored file was no longer the file the user sent. Both now happen
	 * when a model reads one, by `FileConvertService`, in a format that model
	 * takes.
	 */
	_preprocess: async ({
		data,
		filename,
		fallbackMime,
	}: {
		data: Buffer;
		filename: string;
		fallbackMime?: string;
	}) => {
		let thumbnail: Uint8Array<ArrayBuffer> | undefined;
		const mime =
			(await FileTypeUtils.getMime({
				data,
				path: filename,
				fallback: fallbackMime,
			})) ?? "application/octet-stream";

		console.log(`preprocessing file: ${filename} (${mime})`);
		if (
			mime.includes("image/") &&
			["png", "jpg", "jpeg", "gif", "webp", "avif", "tiff", "svg"].some(
				(type) => mime.includes(type),
			)
		) {
			// Only a preview: an image it can't be made from is still uploaded.
			try {
				thumbnail = await sharp(data, { failOn: "none" })
					.resize(256, 256, { fit: "inside", withoutEnlargement: true })
					.webp({ quality: 20 })
					.toBuffer();
			} catch (e) {
				console.warn(`could not make a thumbnail of ${filename}:`, e);
			}
		}

		return { data, mime, thumbnail };
	},
} as const;
