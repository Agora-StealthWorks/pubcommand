/**
 * Strict tool use (`strict: true`) rejects JSON Schema keywords that limit values, e.g.
 * `tools.4.custom: For 'integer' type, property 'minimum' is not supported`. Tools keep those
 * limits for MCP clients and enforce them in code, so before a schema goes to Claude this strips
 * them and writes the limit into the property's description instead.
 */
const LIMIT_KEYWORDS = ["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minLength", "maxLength", "maxItems", "pattern"] as const;

type Schema = Record<string, unknown>;

function isObject(value: unknown): value is Schema {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Plain-language summary of the limits being removed, e.g. "1–100". */
function limitNote(schema: Schema): string | null {
  const parts: string[] = [];
  const min = schema.minimum ?? schema.exclusiveMinimum;
  const max = schema.maximum ?? schema.exclusiveMaximum;
  if (min !== undefined && max !== undefined) parts.push(`${String(min)}–${String(max)}`);
  else if (min !== undefined) parts.push(`at least ${String(min)}`);
  else if (max !== undefined) parts.push(`at most ${String(max)}`);
  if (schema.multipleOf !== undefined) parts.push(`a multiple of ${String(schema.multipleOf)}`);
  if (schema.minLength !== undefined || schema.maxLength !== undefined) {
    parts.push(`${schema.minLength !== undefined ? `${String(schema.minLength)}–` : "up to "}${String(schema.maxLength ?? "any")} characters`);
  }
  if (schema.maxItems !== undefined) parts.push(`up to ${String(schema.maxItems)} items`);
  if (isObject(schema.minItems) || (typeof schema.minItems === "number" && schema.minItems > 1)) parts.push(`at least ${String(schema.minItems)} items`);
  if (schema.pattern !== undefined) parts.push(`matching ${String(schema.pattern)}`);
  return parts.length ? parts.join(", ") : null;
}

/** A copy of the schema that strict tool use accepts. The input is not changed. */
export function strictSafeSchema<T>(schema: T): T {
  return clean(schema) as T;
}

function clean(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(clean);
  if (!isObject(value)) return value;
  const out: Schema = {};
  const note = limitNote(value);
  for (const [key, child] of Object.entries(value)) {
    if ((LIMIT_KEYWORDS as readonly string[]).includes(key)) continue;
    // Only `minItems` of 0 or 1 is allowed.
    if (key === "minItems" && !(typeof child === "number" && child <= 1)) continue;
    // `properties` maps names to schemas; every other object-valued key is a schema or a list of them.
    if (key === "properties" && isObject(child)) {
      out[key] = Object.fromEntries(Object.entries(child).map(([name, sub]) => [name, clean(sub)]));
    } else if (key === "enum" || key === "const" || key === "required" || key === "default" || key === "examples") {
      out[key] = child;
    } else {
      out[key] = clean(child);
    }
  }
  if (note) {
    const description = typeof value.description === "string" && value.description.trim() ? value.description.trim() : "";
    out.description = description ? `${description} (${note})` : `Must be ${note}.`;
  }
  return out;
}
