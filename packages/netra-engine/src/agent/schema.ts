/**
 * A small JSON-Schema subset, enough to validate and repair tool arguments with zero dependencies:
 * type, properties, required, additionalProperties, items, enum, minimum/maximum, minLength/maxLength, minItems/maxItems, default.
 */
export interface JsonSchema {
  type?: "object" | "string" | "number" | "integer" | "boolean" | "array" | "null";
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
  default?: unknown;
}

export interface SchemaRepair { path: string; change: string }

export interface SchemaResult {
  ok: boolean;
  /** The value after deterministic repair (when `repair` was on), otherwise the input. */
  value: unknown;
  errors: string[];
  /** What the deterministic repair changed (coercions, defaults, clamps, stripped fields). */
  repairs: SchemaRepair[];
}

const typeOf = (v: unknown): string => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
const matchesType = (t: NonNullable<JsonSchema["type"]>, v: unknown): boolean =>
  t === "number" ? typeof v === "number" && Number.isFinite(v) : t === "integer" ? typeof v === "number" && Number.isInteger(v) : typeOf(v) === t;

/**
 * Validate `value` against `schema`. With `repair`, first apply the changes that cannot change the caller's meaning: trim strings, coerce
 * "5" to 5 and "true" to true, wrap a lone item in an array, fill defaults, clamp numbers into range, cut over-long strings and lists,
 * and drop unknown fields when the schema forbids them. What is still wrong is reported in `errors`.
 */
export function checkSchema(schema: JsonSchema, value: unknown, options: { repair?: boolean } = {}): SchemaResult {
  const repairs: SchemaRepair[] = [];
  const errors: string[] = [];
  const out = walk(schema, value, "$", Boolean(options.repair), repairs, errors, 0);
  return { ok: errors.length === 0, value: out, errors, repairs };
}

function walk(schema: JsonSchema, value: unknown, path: string, repair: boolean, repairs: SchemaRepair[], errors: string[], depth: number): unknown {
  if (depth > 8) return value;
  let v = value;
  if (v === undefined && schema.default !== undefined && repair) {
    repairs.push({ path, change: "filled default" });
    v = schema.default;
  }
  if (v === undefined) return v;

  if (schema.type && !matchesType(schema.type, v)) {
    const coerced = repair ? coerce(schema.type, v) : undefined;
    if (coerced !== undefined) {
      repairs.push({ path, change: `coerced ${typeOf(v)} to ${schema.type}` });
      v = coerced.value;
    } else {
      errors.push(`${path}: expected ${schema.type}, got ${typeOf(v)}`);
      return v;
    }
  }

  if (typeof v === "string") {
    if (repair && v !== v.trim()) { v = v.trim(); repairs.push({ path, change: "trimmed" }); }
    const s = v as string;
    if (schema.maxLength !== undefined && s.length > schema.maxLength) {
      if (repair) { v = s.slice(0, schema.maxLength); repairs.push({ path, change: `cut to ${schema.maxLength} characters` }); }
      else errors.push(`${path}: longer than ${schema.maxLength} characters`);
    }
    if (schema.minLength !== undefined && (v as string).length < schema.minLength) errors.push(`${path}: shorter than ${schema.minLength} characters`);
  } else if (typeof v === "number") {
    if (schema.minimum !== undefined && v < schema.minimum) {
      if (repair) { v = schema.minimum; repairs.push({ path, change: `raised to ${schema.minimum}` }); } else errors.push(`${path}: below ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && (v as number) > schema.maximum) {
      if (repair) { v = schema.maximum; repairs.push({ path, change: `lowered to ${schema.maximum}` }); } else errors.push(`${path}: above ${schema.maximum}`);
    }
  }

  if (schema.enum && !schema.enum.some((x) => x === v)) {
    const ci = typeof v === "string" ? schema.enum.find((x) => typeof x === "string" && x.toLowerCase() === (v as string).toLowerCase()) : undefined;
    if (repair && ci !== undefined) { v = ci; repairs.push({ path, change: "matched enum case" }); }
    else errors.push(`${path}: must be one of ${schema.enum.map((x) => JSON.stringify(x)).join(", ")}`);
  }

  if (Array.isArray(v)) {
    let list: unknown[] = v;
    if (schema.maxItems !== undefined && list.length > schema.maxItems) {
      if (repair) { list = list.slice(0, schema.maxItems); repairs.push({ path, change: `kept first ${schema.maxItems} items` }); }
      else errors.push(`${path}: more than ${schema.maxItems} items`);
    }
    if (schema.minItems !== undefined && list.length < schema.minItems) errors.push(`${path}: fewer than ${schema.minItems} items`);
    if (schema.items) list = list.map((item, i) => walk(schema.items!, item, `${path}[${i}]`, repair, repairs, errors, depth + 1));
    v = list;
  } else if (v && typeof v === "object" && (schema.properties || schema.required)) {
    const obj: Record<string, unknown> = { ...(v as Record<string, unknown>) };
    for (const [key, sub] of Object.entries(schema.properties ?? {})) {
      const next = walk(sub, obj[key], `${path}.${key}`, repair, repairs, errors, depth + 1);
      if (next !== undefined) obj[key] = next;
    }
    for (const key of schema.required ?? []) if (obj[key] === undefined || obj[key] === null) errors.push(`${path}.${key}: required`);
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(obj)) {
        if (schema.properties && key in schema.properties) continue;
        if (repair) { delete obj[key]; repairs.push({ path: `${path}.${key}`, change: "dropped unknown field" }); }
        else errors.push(`${path}.${key}: unknown field`);
      }
    }
    v = obj;
  }
  return v;
}

function coerce(type: NonNullable<JsonSchema["type"]>, v: unknown): { value: unknown } | undefined {
  if (type === "number" || type === "integer") {
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) {
      const n = Number(v);
      return { value: type === "integer" ? Math.round(n) : n };
    }
    if (type === "integer" && typeof v === "number" && Number.isFinite(v)) return { value: Math.round(v) };
  }
  if (type === "boolean" && typeof v === "string") {
    if (/^(true|yes|1|on)$/i.test(v.trim())) return { value: true };
    if (/^(false|no|0|off)$/i.test(v.trim())) return { value: false };
  }
  if (type === "string" && (typeof v === "number" || typeof v === "boolean")) return { value: String(v) };
  if (type === "array" && v !== null && v !== undefined) return { value: [v] };
  return undefined;
}
