import type { Enum } from "#core/core/services/PostgresService.ts";
import type { zUser } from "#core/features/data/types/user.ts";
import type { FileState } from "#core/features/file/types/file.ts";
import type { UploadState } from "#core/features/file/types/upload.ts";
import { FileUtils } from "#core/features/file/utils/FileUtils.ts";
import { UploadFileService } from "#server/features/upload/services/UploadFileService.ts";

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
		let _uploads = globalThis.db.orm.public.Upload.where({
			userId: user.id,
		}).orderBy((upload) => upload.createdAt.desc());
		if (kind) _uploads = _uploads.where({ kind });
		if (!limit) return { uploads: await _uploads.all(), nextCursor: null };

		// Page by id first, so the rows (thumbnails included) of every other
		// page are never read.
		const ids = (await _uploads.select("id").all()).map((upload) => upload.id);
		const index = Math.max(0, ids.indexOf(cursor ?? ""));
		const pageIds = ids.slice(index, index + limit);
		const nextCursor = index + limit < ids.length ? ids[index + limit] : null;
		const rows = new Map(
			(await _uploads.where((upload) => upload.id.in(pageIds)).all()).map(
				(upload) => [upload.id, upload],
			),
		);
		return {
			uploads: pageIds.flatMap((id) => {
				const upload = rows.get(id);
				return upload ? [upload] : [];
			}),
			nextCursor,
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
								fns.raw`'SKILL.md' = ANY(ARRAY[${f.path}])`.returns(
									"pg/bool@1",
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
		}).delete();
	},
} as const;
