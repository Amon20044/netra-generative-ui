/**
 * Adapter layer between a model's tool call and a JSON Schema. Models that
 * are not using constrained decoding send "3" for 3, "true" for true, one
 * object where a list is expected, `{x,y,z}` for a vector, arguments encoded
 * twice as a JSON string, `null` for optional fields, `scene_id` for
 * `sceneId` and "Spin" for "spin". `coerceToSchema` repairs those against
 * the schema and lists each fix, so the agent sees what changed. It never
 * invents a required value that has no default; `schemaErrors` then reports
 * what is still wrong in words a model can act on.
 */
import { repairJson } from "./repairJson.js";

export type JsonSchema = Record<string, unknown>;

export interface CoerceOptions {
  /** Path prefix used in fix and error messages. Default "$". */
  path?: string;
  /** Drop fields a closed schema (`additionalProperties: false`) does not know. Default true. */
  dropUnknown?: boolean;
  /** Extra field renames, applied before matching (for example `{ position: "pos" }`). */
  aliases?: Record<string, string>;
}

export interface CoerceResult<T = unknown> { value: T; fixes: string[] }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const typeOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);
const norm = (s: string) => s.toLowerCase().replace(/[\s_\-.]/g, "");
const preview = (v: unknown) => {
  let s: string;
  try { s = JSON.stringify(v) ?? String(v); } catch { s = String(v); }
  return s.length > 60 ? s.slice(0, 57) + "..." : s;
};
const typesOf = (schema: JsonSchema): string[] => (schema.type === undefined ? [] : Array.isArray(schema.type) ? (schema.type as string[]) : [schema.type as string]);
const matchesType = (v: unknown, types: string[]) => {
  const t = typeOf(v);
  return types.includes(t) || (types.includes("integer") && Number.isInteger(v)) || (t === "number" && types.includes("number"));
};
const numericItems = (schema: JsonSchema) => {
  const items = schema.items as JsonSchema | undefined;
  return !!items && typesOf(items).some((t) => t === "number" || t === "integer");
};
const constOf = (schema: JsonSchema, key: string) => ((schema.properties as Record<string, JsonSchema> | undefined)?.[key])?.const;
/** The property every variant pins with `const` (a tagged union), if any. */
function discriminator(variants: JsonSchema[]): string | undefined {
  const first = variants[0]?.properties as Record<string, JsonSchema> | undefined;
  if (!first) return undefined;
  return Object.keys(first).find((k) => variants.every((c) => constOf(c, k) !== undefined));
}
const define = (o: Record<string, unknown>, k: string, v: unknown) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });

/**
 * Agent-readable validation for the JSON Schema subset used by tool catalogues
 * (type, enum, const, oneOf/anyOf, properties, required, additionalProperties,
 * items, min/max, minItems/maxItems, minLength/maxLength). Returns up to `limit` messages.
 */
export function schemaErrors(schema: JsonSchema, value: unknown, path = "$", limit = 4): string[] {
  const out: string[] = [];
  walk(schema, value, path, out, limit, 0);
  return out;
}

function walk(schema: JsonSchema, v: unknown, path: string, out: string[], limit: number, depth: number): void {
  if (out.length >= limit || depth > 64) return;
  const variants = (schema.oneOf ?? schema.anyOf) as JsonSchema[] | undefined;
  if (Array.isArray(variants)) {
    const disc = discriminator(variants);
    if (disc && isObj(v)) {
      const chosen = variants.find((c) => constOf(c, disc) === v[disc]);
      if (chosen) { walk(chosen, v, path, out, limit, depth + 1); return; }
      out.push(`Unknown ${path}.${disc}: expected one of ${variants.map((c) => preview(constOf(c, disc))).join(", ")}; got ${preview(v[disc])}`);
      return;
    }
    let best: string[] | undefined;
    for (const choice of variants) {
      const errs: string[] = [];
      walk(choice, v, path, errs, 1, depth + 1);
      if (!errs.length) return;
      // The variant that got furthest (deepest path in its first error) is the one the caller most likely meant.
      if (!best || errs[0]!.split(/[.[]/).length > best[0]!.split(/[.[]/).length) best = errs;
    }
    out.push(`Invalid ${path}: matches none of the ${variants.length} supported forms${best ? ` (closest: ${best[0]})` : ""}`);
    return;
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(v)) {
    const list = (schema.enum as unknown[]).slice(0, 16).map((e) => preview(e)).join(", ");
    out.push(`Unknown ${path}: expected one of ${list}${schema.enum.length > 16 ? ", ..." : ""}; got ${preview(v)}`);
    return;
  }
  if (schema.const !== undefined && schema.const !== v) { out.push(`Expected ${path} to be ${preview(schema.const)}; got ${preview(v)}`); return; }
  const types = typesOf(schema);
  if (types.length && !matchesType(v, types)) { out.push(`Invalid ${path}: expected ${types.join(" or ")}, got ${typeOf(v)} ${preview(v)}`); return; }
  if (typeof v === "number") {
    if (!Number.isFinite(v)) { out.push(`Invalid ${path}: numbers must be finite`); return; }
    const min = schema.minimum as number | undefined, max = schema.maximum as number | undefined;
    if ((min !== undefined && v < min) || (max !== undefined && v > max)) out.push(`Out of range ${path}: ${v} is not within ${min ?? "-inf"}..${max ?? "inf"}`);
    return;
  }
  if (typeof v === "string") {
    const min = schema.minLength as number | undefined, max = schema.maxLength as number | undefined;
    if ((min !== undefined && v.length < min) || (max !== undefined && v.length > max)) out.push(`Invalid length ${path}: ${v.length} characters, expected ${min ?? 0}..${max ?? "any"}`);
    return;
  }
  if (Array.isArray(v)) {
    const min = schema.minItems as number | undefined, max = schema.maxItems as number | undefined;
    if ((min !== undefined && v.length < min) || (max !== undefined && v.length > max)) { out.push(`Invalid count ${path}: ${v.length} items, expected ${min ?? 0}..${max ?? "any"}`); return; }
    if (isObj(schema.items)) v.forEach((item, i) => walk(schema.items as JsonSchema, item, `${path}[${i}]`, out, limit, depth + 1));
    return;
  }
  if (isObj(v)) {
    const props = (schema.properties ?? {}) as Record<string, JsonSchema>;
    for (const key of (schema.required ?? []) as string[]) if (!Object.hasOwn(v, key)) out.push(`Missing ${path}.${key}`);
    for (const [key, value] of Object.entries(v)) {
      if (out.length >= limit) return;
      if (Object.hasOwn(props, key)) walk(props[key]!, value, `${path}.${key}`, out, limit, depth + 1);
      else if (schema.additionalProperties === false) out.push(`Unexpected ${path}.${key}: known fields are ${Object.keys(props).join(", ") || "none"}`);
      else if (isObj(schema.additionalProperties)) walk(schema.additionalProperties as JsonSchema, value, `${path}.${key}`, out, limit, depth + 1);
    }
  }
}

export function coerceToSchema<T = unknown>(value: unknown, schema: JsonSchema, options: CoerceOptions = {}): CoerceResult<T> {
  const fixes: string[] = [];
  const v = coerce(value, schema, options.path ?? "$", fixes, options, 0);
  return { value: v as T, fixes };
}

function coerce(v: unknown, schema: JsonSchema, path: string, fixes: string[], o: CoerceOptions, depth: number): unknown {
  if (depth > 64 || v === undefined || !isObj(schema)) return v;
  const variants = (schema.oneOf ?? schema.anyOf) as JsonSchema[] | undefined;
  if (Array.isArray(variants)) {
    for (const choice of variants) if (!schemaErrors(choice, v, path, 1).length) return v;
    // A tagged union ({op: "move", ...} | {op: "add", ...}): fix the tag, then coerce against that one variant.
    const disc = discriminator(variants);
    if (disc && isObj(v)) {
      const tag = v[disc];
      const chosen = variants.find((c) => constOf(c, disc) === tag) ?? (typeof tag === "string" ? variants.find((c) => typeof constOf(c, disc) === "string" && norm(constOf(c, disc) as string) === norm(tag)) : undefined);
      if (chosen) return coerce(v, chosen, path, fixes, o, depth + 1);
      return v;
    }
    for (const choice of variants) {
      const local: string[] = [];
      const c = coerce(v, choice, path, local, o, depth + 1);
      if (!schemaErrors(choice, c, path, 1).length) { fixes.push(...local); return c; }
    }
    return v;
  }
  if (Array.isArray(schema.enum)) v = matchEnum(v, schema.enum as unknown[], path, fixes);
  if (schema.const !== undefined && v !== schema.const && typeof v === "string" && typeof schema.const === "string" && norm(v) === norm(schema.const)) {
    fixes.push(`${path}: read ${preview(v)} as ${preview(schema.const)}`);
    v = schema.const;
  }
  const types = typesOf(schema);
  if (!types.length || matchesType(v, types) || (typeof v === "number" && Number.isFinite(v) && types.includes("integer"))) {
    if (Array.isArray(v)) return coerceArray(v, schema, path, fixes, o, depth);
    if (isObj(v) && (schema.properties || schema.additionalProperties !== undefined || types.includes("object"))) return coerceObject(v, schema, path, fixes, o, depth);
    if (typeof v === "number") return fitNumber(v, schema, types, path, fixes);
    return v;
  }
  for (const t of types) {
    const c = convert(v, t, schema, path, fixes);
    if (c !== FAIL) return coerce(c, schema, path, fixes, o, depth + 1);
  }
  return v;
}

const FAIL = Symbol("fail");

function fitNumber(v: number, schema: JsonSchema, types: string[], path: string, fixes: string[]): number {
  let n = v;
  if (types.includes("integer") && !types.includes("number") && !Number.isInteger(n)) { n = Math.round(n); fixes.push(`${path}: rounded ${v} to ${n}`); }
  const min = schema.minimum as number | undefined, max = schema.maximum as number | undefined;
  if (min !== undefined && n < min) { fixes.push(`${path}: raised ${n} to the minimum ${min}`); n = min; }
  if (max !== undefined && n > max) { fixes.push(`${path}: lowered ${n} to the maximum ${max}`); n = max; }
  return n;
}

function matchEnum(v: unknown, values: unknown[], path: string, fixes: string[]): unknown {
  if (values.includes(v)) return v;
  if (typeof v === "string") {
    const hits = values.filter((e) => typeof e === "string" && norm(e) === norm(v));
    if (hits.length === 1) { fixes.push(`${path}: read ${preview(v)} as ${preview(hits[0])}`); return hits[0]; }
    const n = Number(v.trim());
    if (v.trim() && Number.isFinite(n) && values.includes(n)) { fixes.push(`${path}: read ${preview(v)} as ${n}`); return n; }
  }
  if (typeof v === "number" && values.includes(String(v))) { fixes.push(`${path}: read ${v} as ${preview(String(v))}`); return String(v); }
  return v;
}

const NUMBER_TEXT = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*(?:px)?\s*$/;

function convert(v: unknown, type: string, schema: JsonSchema, path: string, fixes: string[]): unknown {
  switch (type) {
    case "number":
    case "integer": {
      if (typeof v === "string") {
        const m = NUMBER_TEXT.exec(v);
        if (m) { const n = Number(m[1]); if (Number.isFinite(n)) { fixes.push(`${path}: read ${preview(v)} as ${n}`); return n; } }
      }
      if (Array.isArray(v) && v.length === 1 && typeof v[0] === "number") { fixes.push(`${path}: unwrapped a one-item list`); return v[0]; }
      return FAIL;
    }
    case "boolean": {
      if (typeof v === "string") {
        const t = v.trim().toLowerCase();
        if (["true", "yes", "on", "1"].includes(t)) { fixes.push(`${path}: read ${preview(v)} as true`); return true; }
        if (["false", "no", "off", "0"].includes(t)) { fixes.push(`${path}: read ${preview(v)} as false`); return false; }
      }
      if (v === 1 || v === 0) { fixes.push(`${path}: read ${v} as ${v === 1}`); return v === 1; }
      return FAIL;
    }
    case "string": {
      if (typeof v === "number" || typeof v === "boolean") { fixes.push(`${path}: read ${v} as text`); return String(v); }
      if (Array.isArray(v) && v.length === 1 && typeof v[0] === "string") { fixes.push(`${path}: unwrapped a one-item list`); return v[0]; }
      return FAIL;
    }
    case "null":
      if (v === "null" || v === "") { fixes.push(`${path}: read ${preview(v)} as null`); return null; }
      return FAIL;
    case "array": {
      if (typeof v === "string") {
        const r = repairJson(v, { expect: "array" });
        if (r.ok && r.value !== undefined && v.trim().startsWith("[")) { fixes.push(`${path}: decoded a list sent as text`); return r.value; }
        if (numericItems(schema)) {
          const parts = v.trim().replace(/^[([]|[)\]]$/g, "").split(/[\s,;]+/).filter(Boolean).map(Number);
          if (parts.length && parts.every(Number.isFinite)) { fixes.push(`${path}: read ${preview(v)} as a number list`); return parts; }
        }
      }
      if (isObj(v)) {
        const keys = Object.keys(v);
        if (numericItems(schema) && keys.length >= 2 && keys.every((k) => /^[xyzw]$/i.test(k))) {
          const order = ["x", "y", "z", "w"].filter((k) => keys.some((key) => key.toLowerCase() === k));
          const pick = (k: string) => v[k] ?? v[k.toUpperCase()];
          const list = order.map(pick);
          if (list.every((n) => typeof n === "number" || (typeof n === "string" && NUMBER_TEXT.test(n)))) {
            fixes.push(`${path}: read {${order.join(",")}} as a vector`);
            return list.map(Number);
          }
        }
        if (keys.length && keys.every((k, i) => k === String(i))) { fixes.push(`${path}: read an index-keyed object as a list`); return keys.map((k) => v[k]); }
      }
      // One item where a list is expected: wrap it when it fits the item schema.
      if (v !== null && isObj(schema.items)) {
        const item = coerceToSchema(v, schema.items as JsonSchema).value;
        if (!schemaErrors(schema.items as JsonSchema, item, path, 1).length) { fixes.push(`${path}: wrapped a single value in a list`); return [v]; }
      }
      return FAIL;
    }
    case "object": {
      if (typeof v === "string" && v.trim().startsWith("{")) {
        const r = repairJson(v, { expect: "object" });
        if (r.ok) { fixes.push(`${path}: decoded an object sent as text`); return r.value; }
      }
      return FAIL;
    }
  }
  return FAIL;
}

function coerceArray(v: unknown[], schema: JsonSchema, path: string, fixes: string[], o: CoerceOptions, depth: number): unknown[] {
  if (!isObj(schema.items)) return v;
  return v.map((item, i) => coerce(item, schema.items as JsonSchema, `${path}[${i}]`, fixes, o, depth + 1));
}

function coerceObject(v: Record<string, unknown>, schema: JsonSchema, path: string, fixes: string[], o: CoerceOptions, depth: number): Record<string, unknown> {
  const props = (schema.properties ?? {}) as Record<string, JsonSchema>;
  const required = new Set((schema.required ?? []) as string[]);
  const known = Object.keys(props);
  const out: Record<string, unknown> = {};
  for (const [rawKey, value] of Object.entries(v)) {
    let key = rawKey;
    if (!Object.hasOwn(props, key)) {
      const alias = o.aliases?.[key];
      const match = alias && Object.hasOwn(props, alias) ? alias : known.find((k) => norm(k) === norm(key));
      if (match && !Object.hasOwn(v, match)) { fixes.push(`${path}: renamed ${preview(key)} to ${preview(match)}`); key = match; }
    }
    const prop = props[key];
    if (!prop) {
      if (schema.additionalProperties === false && o.dropUnknown !== false) { fixes.push(`${path}: dropped unknown field ${preview(rawKey)} (known: ${known.join(", ") || "none"})`); continue; }
      define(out, key, isObj(schema.additionalProperties) ? coerce(value, schema.additionalProperties as JsonSchema, `${path}.${key}`, fixes, o, depth + 1) : value);
      continue;
    }
    if (value === null && !required.has(key) && !typesOf(prop).includes("null")) { fixes.push(`${path}: removed empty optional field ${preview(key)}`); continue; }
    define(out, key, coerce(value, prop, `${path}.${key}`, fixes, o, depth + 1));
  }
  for (const key of required) {
    if (!Object.hasOwn(out, key) && props[key] && props[key]!.default !== undefined) {
      define(out, key, structuredClone(props[key]!.default));
      fixes.push(`${path}: filled ${key} with its default ${preview(props[key]!.default)}`);
    }
  }
  return out;
}

/** The closest name in `names` to `asked` (case, separators and a missing prefix ignored; then edit distance ≤ 2). */
export function closestName(asked: string, names: readonly string[], prefix = ""): string | undefined {
  const a = norm(asked);
  const exact = names.find((n) => norm(n) === a || norm(n) === norm(prefix + asked));
  if (exact) return exact;
  let best: string | undefined, bestD = 3;
  for (const n of names) {
    const d = distance(a, norm(n));
    if (d < bestD) { best = n; bestD = d; }
  }
  return best;
}

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length]!;
}
