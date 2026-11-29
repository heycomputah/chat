import { TRPCError } from "@trpc/server";
import type { zUser } from "#core/features/data/types/user.ts";

/**
 * How much an account stores, and the cap on it for anonymous accounts.
 *
 * Usage is the bytes of everything the account owns: messages, files,
 * upload thumbnails, subagents, memories, actions and dreams. Binary columns
 * count their length; JSON columns their text.
 *
 * Only growth is checked: a write that shrinks or deletes data always goes
 * through, so an account over the cap can always free space.
 */

/** A user as the session has it: `isAnonymous` is looked up when absent. */
type UsageUser = Pick<zUser, "id"> & { isAnonymous?: boolean | null };

/** What an anonymous account may store in total. */
const ANONYMOUS_LIMIT = 10 * 1024 * 1024;

const encoder = new TextEncoder();

const format = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export const UsageService = {
	anonymousLimit: ANONYMOUS_LIMIT,

	isAnonymous: async (user: UsageUser) => {
		if (typeof user.isAnonymous === "boolean") return user.isAnonymous;
		const row = (await globalThis.db.orm.public.User.where({ id: user.id })
			.select("isAnonymous")
			.first()) as { isAnonymous: boolean | null } | null;
		return !!row?.isAnonymous;
	},

	/** The bytes `values` take as JSON, as a JSON column stores them. */
	getJsonBytes: (...values: unknown[]) =>
		values.reduce<number>(
			(sum, value) =>
				value === undefined
					? sum
					: sum + encoder.encode(JSON.stringify(value)).byteLength,
			0,
		),

	/** Everything `user` stores, in bytes: one query, summed per table. */
	getUsage: async ({ user }: { user: UsageUser }): Promise<number> => {
		const query = globalThis.db.sql.public.user
			.select((f, fns) => ({
				bytes: fns.raw`(
					(SELECT COALESCE(SUM(OCTET_LENGTH("data"::text) + OCTET_LENGTH("config"::text) + COALESCE(OCTET_LENGTH("metadata"::text), 0)), 0) FROM "message" WHERE "userId" = ${f.id})
					+ (SELECT COALESCE(SUM(OCTET_LENGTH("data")), 0) FROM "file" WHERE "userId" = ${f.id})
					+ (SELECT COALESCE(SUM(COALESCE(OCTET_LENGTH("thumbnail"), 0)), 0) FROM "upload" WHERE "userId" = ${f.id})
					+ (SELECT COALESCE(SUM(OCTET_LENGTH("data"::text) + COALESCE(OCTET_LENGTH("metadata"::text), 0)), 0) FROM "subagent" WHERE "userId" = ${f.id})
					+ (SELECT COALESCE(SUM(OCTET_LENGTH("fact")), 0) FROM "memory" WHERE "userId" = ${f.id})
					+ (SELECT COALESCE(SUM(OCTET_LENGTH("data"::text) + OCTET_LENGTH("config"::text)), 0) FROM "action" WHERE "userId" = ${f.id})
					+ (SELECT COALESCE(SUM(OCTET_LENGTH("data"::text) + OCTET_LENGTH("config"::text) + COALESCE(OCTET_LENGTH("metadata"::text), 0)), 0) FROM "dream" WHERE "userId" = ${f.id})
				)::text`.returns("pg/text@1"),
			}))
			.where((f, fns) => fns.eq(f.id, user.id))
			.build();
		const rows = (await globalThis.db.runtime().query(query).toArray()) as {
			bytes: string | null;
		}[];
		return Number(rows[0]?.bytes ?? 0);
	},

	/**
	 * Throws when storing `bytes` more would take an anonymous account past
	 * its cap. `bytes` is the growth: what is written less what it replaces.
	 * Given as a function, it is only worked out for an anonymous account.
	 */
	assertCanStore: async ({
		user,
		bytes,
	}: {
		user: UsageUser;
		bytes: number | (() => number | Promise<number>);
	}) => {
		if (!(await UsageService.isAnonymous(user))) return;
		const adding = typeof bytes === "function" ? await bytes() : bytes;
		if (adding <= 0) return;
		const used = await UsageService.getUsage({ user });
		if (used + adding <= ANONYMOUS_LIMIT) return;
		throw new TRPCError({
			code: "PAYLOAD_TOO_LARGE",
			message: `Anonymous accounts can store up to ${format(ANONYMOUS_LIMIT)}, and this would use ${format(used + adding)}. Sign in to store more, or delete something to make room.`,
		});
	},
} as const;
