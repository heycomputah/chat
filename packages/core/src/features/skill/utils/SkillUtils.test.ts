import { SkillUtils } from "#core/features/skill/utils/SkillUtils.ts";

const skill = (name: string, path: string, error?: string) => ({
	name,
	path,
	description: "",
	attributes: {},
	...(error ? { error } : {}),
});

describe("SkillUtils.dedupe", () => {
	it("ignores a skill named like one found before it", () => {
		const skills = SkillUtils.dedupe([
			skill("", "/broken", "Unrecognized format"),
			skill("one", "/a"),
			skill("two", "/b"),
			skill("one", "/c"),
		]);
		expect(skills.map((skill) => skill.error)).toEqual([
			"Unrecognized format",
			undefined,
			undefined,
			'Ignored: "one" is already provided by /a',
		]);
		expect(skills.map(SkillUtils.usable)).toEqual([false, true, true, false]);
	});
});
