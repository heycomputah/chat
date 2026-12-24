import { describe, expect, it } from "vitest";
import { z } from "zod";
import { JsonSchemaUtils } from "#core/features/tool/utils/JsonSchemaUtils.ts";

const toJson = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "input" });

describe("JsonSchemaUtils.toZod", () => {
	it("takes a schema Zod can express as it is", () => {
		const { schema, error } = JsonSchemaUtils.toZod({
			type: "object",
			properties: { city: { type: "string" } },
			required: ["city"],
		});
		expect(error).toBeUndefined();
		expect(schema.safeParse({ city: "Paris" }).success).toBe(true);
		expect(schema.safeParse({}).success).toBe(false);
	});

	it("leaves out a condition, and keeps everything else", () => {
		// Firecrawl's `firecrawl_batch_status`, in short.
		const { schema, error } = JsonSchemaUtils.toZod({
			type: "object",
			properties: {
				jobId: { type: "string", description: "The job" },
				limit: { type: "integer", minimum: 1, maximum: 500 },
			},
			if: { required: ["jobId"] },
			else: { properties: { limit: { maximum: 100 } } },
			additionalProperties: false,
		});
		expect(String(error)).toContain("if/then/else");
		expect(schema.safeParse({ limit: 200 }).success).toBe(true);
		expect(schema.safeParse({ limit: 501 }).success).toBe(false);
		expect(schema.safeParse({ other: 1 }).success).toBe(false);
		expect(toJson(schema)).toMatchObject({
			type: "object",
			properties: {
				jobId: { type: "string", description: "The job" },
				limit: { type: "integer", maximum: 500 },
			},
			additionalProperties: false,
		});
	});

	it("reaches nested rules, but not properties named as they are", () => {
		const { schema } = JsonSchemaUtils.toZod({
			type: "object",
			properties: {
				if: { type: "string" },
				not: { type: "number" },
				nested: {
					type: "array",
					items: { type: "string", not: { const: "x" } },
				},
			},
			required: ["if", "not"],
			// biome-ignore lint/suspicious/noThenProperty: a JSON schema keyword
			allOf: [{ if: { required: ["if"] }, then: { required: ["nested"] } }],
		});
		expect(schema.safeParse({ if: "a", not: 1, nested: ["x"] }).success).toBe(
			true,
		);
		expect(schema.safeParse({ if: "a" }).success).toBe(false);
		expect(toJson(schema)).not.toHaveProperty("allOf");
	});

	it("doesn't reject what matches several options once told apart", () => {
		const { schema } = JsonSchemaUtils.toZod({
			type: "object",
			oneOf: [
				{ type: "object", properties: {}, not: { required: ["b"] } },
				{ type: "object", properties: {}, required: ["b"] },
			],
		});
		expect(schema.safeParse({ b: 1 }).success).toBe(true);
	});

	it("takes any object when nothing of the schema can be kept", () => {
		const { schema, error } = JsonSchemaUtils.toZod({
			type: "object",
			properties: { a: { $ref: "#/nowhere" } },
		});
		expect(error).toBeDefined();
		expect(schema.safeParse({ a: 1 })).toMatchObject({ data: { a: 1 } });
	});
});
