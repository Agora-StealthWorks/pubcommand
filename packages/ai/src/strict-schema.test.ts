import { describe, expect, it } from "vitest";
import { strictSafeSchema } from "./strict-schema";

describe("strictSafeSchema", () => {
  it("strips integer limits inside anyOf and notes them in the description", () => {
    const schema = {
      type: "object",
      additionalProperties: false,
      required: ["limit", "page"],
      properties: {
        limit: { anyOf: [{ type: "integer", minimum: 1, maximum: 100, description: "Rows per page." }, { type: "null" }], description: "Rows per page." },
        page: { anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }] },
      },
    };
    const out = strictSafeSchema(schema);
    expect(out.properties.limit.anyOf[0]).toEqual({ type: "integer", description: "Rows per page. (1–100)" });
    expect(out.properties.page.anyOf[0]).toEqual({ type: "integer", description: "Must be at least 1." });
    expect(JSON.stringify(out)).not.toMatch(/"(minimum|maximum)"/);
    // The original is unchanged (MCP clients still see the limits).
    expect(schema.properties.limit.anyOf[0]).toHaveProperty("minimum", 1);
  });

  it("keeps enums, required lists and property names that look like keywords", () => {
    const schema = { type: "object", required: ["pattern"], properties: { pattern: { type: "string", enum: ["a", "b"], maxLength: 10 } }, additionalProperties: false };
    const out = strictSafeSchema(schema);
    expect(out.required).toEqual(["pattern"]);
    expect(out.properties.pattern).toEqual({ type: "string", enum: ["a", "b"], description: "Must be up to 10 characters." });
  });

  it("allows minItems of 0 or 1 only", () => {
    expect(strictSafeSchema({ type: "array", items: { type: "string" }, minItems: 1 })).toEqual({ type: "array", items: { type: "string" }, minItems: 1 });
    expect(strictSafeSchema({ type: "array", items: { type: "string" }, minItems: 3 })).toEqual({ type: "array", items: { type: "string" }, description: "Must be at least 3 items." });
  });
});
