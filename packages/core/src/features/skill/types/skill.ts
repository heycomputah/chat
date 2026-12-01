import { z } from "zod";

export const zSkill = z.object({
	name: z.string(),
	path: z.string(),
	description: z.string(),
	attributes: z.record(z.string(), z.unknown()),
	/** Why the skill can't be used: listed, but never enabled or offered. */
	error: z.string().optional(),
});
export type zSkill = z.infer<typeof zSkill>;
