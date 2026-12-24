import { z } from "zod";

type JsonSchema = Parameters<typeof z.fromJSONSchema>[0];
type SchemaObject = Record<string, unknown>;

/** Keywords Zod has no counterpart for, and refuses a whole schema over. */
const UNSUPPORTED = new Set([
	"if",
	"then",
	"else",
	"dependentRequired",
	"dependentSchemas",
	"unevaluatedItems",
	"unevaluatedProperties",
]);
/** Keywords that hold schemas by name, where a name may be any keyword. */
const MAPS = new Set([
	"properties",
	"patternProperties",
	"$defs",
	"definitions",
]);
/** Keywords that hold a schema, or a list of them. */
const SCHEMAS = new Set([
	"items",
	"prefixItems",
	"additionalItems",
	"additionalProperties",
	"propertyNames",
	"contains",
	"anyOf",
	"oneOf",
	"allOf",
]);

const isObject = (value: unknown): value is SchemaObject =>
	!!value && typeof value === "object" && !Array.isArray(value);

/**
 * `schema` without what Zod can't express. It only ever takes more than it
 * did: every rule left out is one fewer to break.
 */
const relax = (schema: unknown): unknown => {
	if (Array.isArray(schema)) return schema.map(relax);
	if (!isObject(schema)) return schema;

	const relaxed: SchemaObject = {};
	for (const [key, value] of Object.entries(schema)) {
		if (UNSUPPORTED.has(key)) continue;
		// Only `not: {}`, which nothing matches, has a counterpart.
		if (key === "not" && !(isObject(value) && !Object.keys(value).length))
			continue;
		if (key === "$ref" && typeof value === "string" && !value.startsWith("#"))
			continue;

		if (MAPS.has(key) && isObject(value)) {
			relaxed[key] = Object.fromEntries(
				Object.entries(value).map(([name, child]) => [name, relax(child)]),
			);
		} else if (key === "allOf" && Array.isArray(value)) {
			// One that held only a condition has nothing left to say.
			const rest = value
				.map(relax)
				.filter((child) => !isObject(child) || Object.keys(child).length);
			if (rest.length) relaxed.allOf = rest;
		} else if (key === "oneOf") {
			// Options told apart by a rule left out can now match together. Beside
			// an `anyOf` there is nowhere to say so, and they go unsaid.
			if (schema.anyOf === undefined) relaxed.anyOf = relax(value);
		} else if (SCHEMAS.has(key)) {
			relaxed[key] = relax(value);
		} else {
			relaxed[key] = value;
		}
	}
	return relaxed;
};

export const JsonSchemaUtils = {
	/**
	 * A JSON schema written elsewhere, such as an MCP server's, as a Zod one.
	 * Where Zod can't express all of it, the rules it can't are left for whoever
	 * wrote it to enforce, and `error` says what was in the way.
	 */
	toZod: (schema: unknown): { schema: z.ZodType; error?: unknown } => {
		try {
			return { schema: z.fromJSONSchema(schema as JsonSchema) };
		} catch (error) {
			try {
				return { schema: z.fromJSONSchema(relax(schema) as JsonSchema), error };
			} catch {
				return { schema: z.looseObject({}), error };
			}
		}
	},
} as const;
