import { FileUtils } from "#core/features/file/utils/FileUtils.ts";
import { PathUtils } from "#core/features/file/utils/PathUtils.ts";
import type { zSkill } from "#core/features/skill/types/skill.ts";
import { fm } from "#core/index.ts";

export const SkillUtils = {
	/**
	 * Finds a SKILL.md in a list of files and parses it into a {@link zSkill}.
	 */
	buildSkill: ({
		files,
	}: {
		files: {
			path: string;
			data: Uint8Array | string;
		}[];
	}) => {
		let skillMd: (typeof files)[number] | undefined;

		const maxDepth = Math.max(
			...files.map((file) => PathUtils.split(file).length),
		);
		for (let i = 0; i < maxDepth; i++) {
			skillMd = files.find(
				(file) => PathUtils.split(file).at(i)?.toLowerCase() === "skill.md",
			);
			if (skillMd) break;
		}
		if (!skillMd) {
			console.log("[SkillUtils] no skill.md found:", files);
			return null;
		}

		const {
			attributes: { name, description, ...attributes },
		} = fm<{ name: string; description: string }>(
			FileUtils.getTextFromBytes(skillMd) ?? "",
		);
		if (!name) {
			console.log("[SkillUtils] invalid skill.md:", files);
			return null;
		}

		return {
			name: name,
			path: skillMd.path,
			description: description,
			attributes: attributes,
		};
	},

	/** Whether a skill can be enabled and offered to the model. */
	usable: (skill: zSkill) => !!skill.name && !skill.error,

	/**
	 * Skills in discovery order, each one named like a skill found before it
	 * ignored with an error, as the model knows skills by name.
	 */
	dedupe: (skills: zSkill[]): zSkill[] => {
		const seen = new Map<string, zSkill>();
		return skills.map((skill) => {
			if (!SkillUtils.usable(skill)) return skill;
			const prior = seen.get(skill.name);
			if (!prior) {
				seen.set(skill.name, skill);
				return skill;
			}
			return {
				...skill,
				error: `Ignored: "${skill.name}" is already provided by ${prior.path}`,
			};
		});
	},
} as const;
