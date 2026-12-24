import { UploadService } from "#server/features/upload/services/UploadService.ts";
import { testUser } from "#server/tests.ts";

const user = testUser();
const other = testUser();

const skillUser = testUser();

/** Creates skills, returning each one's name with the ids of its files. */
const createSkills = async (owner: typeof user, names: string[]) => {
	for (const name of names) {
		const id = `${owner.id}_${name}`;
		await db.orm.public.Upload.create({
			id,
			userId: owner.id,
			name,
			kind: "SKILL",
		});
		await db.orm.public.File.create({
			id: `${id}_file`,
			userId: owner.id,
			uploadId: id,
			path: ["SKILL.md"],
			mime: "text/markdown",
			data: new TextEncoder().encode(name),
		});
	}
	return names.map((name) => [name, [`${owner.id}_${name}_file`]]);
};

const create = (id: string, createdAt: string, owner = user) =>
	db.orm.public.Upload.create({
		id: `${owner.id}_${id}`,
		userId: owner.id,
		name: id,
		kind: id === "skill" ? "SKILL" : "ATTACHMENT",
		createdAt: Temporal.PlainDateTime.from(createdAt),
	});

describe("UploadService.getUploads", () => {
	beforeAll(async () => {
		await create("a", "2026-01-01T00:00:00.123");
		// Uploaded together, as one selection of files is.
		await create("b", "2026-01-02T00:00");
		await create("c", "2026-01-02T00:00");
		await create("d", "2026-01-02T00:00");
		await create("e", "2026-01-03T00:00");
		await create("skill", "2026-01-04T00:00");
		await create("x", "2026-01-02T00:00", other);
	});

	const names = async (limit?: number, cursor?: string) => {
		const page = await UploadService.getUploads({
			user,
			kind: "ATTACHMENT",
			limit,
			cursor,
		});
		return {
			names: page.uploads.map((upload) => upload.name),
			next: page.nextCursor ?? undefined,
		};
	};

	it("pages newest first, across uploads made at once", async () => {
		const all = ["e", "d", "c", "b", "a"];
		expect(await names()).toEqual({ names: all, next: undefined });
		for (const limit of [1, 2, 3, 4, 5, 6]) {
			const pages: string[][] = [];
			let cursor: string | undefined;
			do {
				const page = await names(limit, cursor);
				pages.push(page.names);
				cursor = page.next;
			} while (cursor);
			expect(pages.flat()).toEqual(all);
			expect(pages).toHaveLength(Math.ceil(all.length / limit));
		}
	});

	it("goes on from where a page ended once its uploads are deleted", async () => {
		const first = await names(2);
		await UploadService.deleteUpload({ user, id: `${user.id}_d` });
		expect((await names(2, first.next)).names).toEqual(["c", "b"]);
	});
});

describe("UploadService.getSkills", () => {
	it("gives each skill its own file, and none of another user's", async () => {
		const owner = await createSkills(skillUser, ["one", "two"]);
		await createSkills(other, ["theirs"]);
		const skills = await UploadService.getSkills({ user: skillUser });
		expect(
			skills
				.map((skill) => [skill.name, skill.files.map((file) => file.id)])
				.toSorted(),
		).toEqual(owner);
	});
});
