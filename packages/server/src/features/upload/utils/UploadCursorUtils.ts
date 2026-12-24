import type { UploadState } from "#core/features/file/types/upload.ts";

type UploadPosition = Pick<UploadState, "createdAt" | "id">;

/**
 * Where a page of uploads ended, as the client hands it back. It holds the
 * position itself rather than naming an upload to look up, so the next page is
 * still found after that upload is deleted.
 */
export const UploadCursorUtils = {
	format: ({ createdAt, id }: UploadPosition) => `${createdAt}_${id}`,

	parse: (cursor: string): UploadPosition => {
		const separator = cursor.indexOf("_");
		if (separator < 0) throw new Error("invalid upload cursor");
		return {
			createdAt: Temporal.PlainDateTime.from(cursor.slice(0, separator)),
			id: cursor.slice(separator + 1),
		};
	},
} as const;
