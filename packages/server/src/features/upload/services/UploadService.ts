import type { Enum } from "#core/core/services/PostgresService.ts";
import type { zUser } from "#core/features/data/types/user.ts";
import type { FileState } from "#core/features/file/types/file.ts";
import type { UploadState } from "#core/features/file/types/upload.ts";
import { FileUtils } from "#core/features/file/utils/FileUtils.ts";
import { UploadFileService } from "#server/features/upload/services/UploadFileService.ts";
import { UploadCursorUtils } from "#server/features/upload/utils/UploadCursorUtils.ts";

/**
 * Upload management.
 */
export const UploadService = {
	getUploads: async ({
		user,
		kind,
		limit,
		cursor,
	}: {
		user: zUser;
		kind?: Enum["UploadKind"];
		limit?: number;
		cursor?: string;
	}) => {
		const query = globalThis.db.orm.public.Upload.where({
			userId: user.id,
			...(kind && { kind }),
		}).orderBy([
			(upload) => upload.createdAt.desc(),
			(upload) => upload.id.desc(),
		]);

		if (!limit) return { uploads: await query.all(), nextCursor: null };

		const after = cursor ? UploadCursorUtils.parse(cursor) : null;
		// One more than asked for tells whether there is another page.
		const rows = await (after ? query.cursor(after) : query)
			.limit(limit + 1)
			.all();
		const uploads = rows.slice(0, limit);
		const last = uploads.at(-1);
		return {
			uploads,
			nextCursor:
				last && rows.length > limit ? UploadCursorUtils.format(last) : null,
		};
	},

	getSkills: async ({ user }: { user: zUser }) => {
		const uploads = await globalThis.db.orm.public.Upload.where({
			userId: user.id,
			kind: "SKILL",
		}).all();
		const skills: (UploadState & { files: FileState[] })[] = [];
		for (const upload of uploads) {
			skills.push({
				...upload,
				files: FileUtils.toFileStates(
					await globalThis.db.runtime().query(
						globalThis.db.sql.public.file
							.select(
								"id",
								"userId",
								"uploadId",
								"chatId",
								"path",
								"mime",
								"data",
								"createdAt",
								"updatedAt",
							)
							.where((f, fns) =>
								fns.and(
									fns.eq(f.userId, user.id),
									fns.eq(f.uploadId, upload.id),
									fns.raw`'SKILL.md' = ANY(ARRAY[${f.path}])`.returns(
										"pg/bool@1",
									),
								),
							)
							.build(),
					),
					"skills",
				),
			});
		}
		return skills;
	},

	createUpload: async ({
		user,
		kind,
		file,
	}: {
		user: zUser;
		kind: Enum["UploadKind"];
		file: File;
	}) => {
		return file.name.endsWith(".zip")
			? await UploadFileService.uploadZip({
					user,
					zip: await file.arrayBuffer(),
					kind,
				})
			: await UploadFileService.upload({
					user,
					files: [[file.name, await file.arrayBuffer()]],
					kind,
				});
	},

	deleteUpload: async ({ user, id }: { user: zUser; id: string }) => {
		await globalThis.db.orm.public.Upload.where({
			userId: user.id,
			id,
		}).deleteFirst();
	},
} as const;
