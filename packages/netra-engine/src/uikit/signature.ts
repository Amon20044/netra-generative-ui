/**
 * Compact signatures. A component is written as a JSON tuple, `["Stat", "Revenue", "$48k", 0.12]`: its name, then its arguments
 * in the order its signature lists them. The model sends values only. Names, placement and styling belong to the renderer, so a
 * screen costs far fewer output tokens than `{ "type": ..., "label": ... }` objects, and children nest inline, so there are no ids
 * or references that could dangle or be left unreachable.
 *
 * One module serves any catalogue described as `Signature`s:
 * - `UI_SIGNATURES` is Netra's own catalogue; `normalizeUi` turns tuples into ordinary nodes with `tupleToNode` (forgiving).
 * - `checkUiTuples` is the strict validator (types, closed enums, required arguments, allowed children), used by tests and by the
 *   benchmark protocol on a third-party catalogue.
 * - `buildSignaturePrompt` prints a catalogue as one line per component, naming each repeated child union once.
 */
import { EXTRA_ITEM_KEYS, EXTRA_SIGNATURES } from "./extraCatalog.js";

export type ArgType = "string" | "number" | "scalar" | "boolean" | "array" | "object" | "node" | "nodes" | "any";

export interface ArgSpec {
  name: string;
  /** Default `any`. `scalar` is a string or a number; `node` is one component tuple, `nodes` a list of them. */
  type?: ArgType;
  req?: boolean;
  /** Closed set of values (strings). */
  enum?: readonly string[];
  /** For `node` / `nodes`: the component names this slot accepts. */
  allowed?: readonly string[];
  /** Printed after the name in the prompt instead of the type, e.g. `[[label,value]]`. */
  hint?: string;
  /**
   * For `array`: each entry is a tuple with these fields in order (or an object with them by name). A last `nodes` field takes every
   * remaining position, so `[label, ...components]` is `[r("label", "string"), a("children", "nodes")]`. The checker validates the
   * entries and their components, and the normaliser turns tuple entries into objects, from this one description.
   */
  item?: readonly ArgSpec[];
}

export interface Signature {
  name: string;
  args: readonly ArgSpec[];
  /** Container: component tuples, and lists of them, among its arguments are its children, wherever they sit. */
  children?: boolean;
  /**
   * Hosts children without being a container: component tuples written after its arguments (a Button under Steps, a Badge in a Stat)
   * are shown in one slot below its own content. Item tuples (Steps, List, Timeline, KeyValue) may end with child components too.
   */
  inject?: boolean;
  /** One short phrase for the prompt. */
  desc?: string;
}

export type SignatureSet = ReadonlyMap<string, Signature>;
export const signatureSet = (sigs: readonly Signature[]): SignatureSet => new Map(sigs.map((sig) => [sig.name, sig]));

/** `slot-mismatch`: a known component in a slot that does not list it (stricter than most validators, so reported on its own). */
export type SignatureIssueClass = "malformed-syntax" | "root-missing" | "hallucinated-component" | "required-field" | "enum-mismatch" | "signature-mismatch" | "slot-mismatch";
export interface SignatureIssue { cls: SignatureIssueClass; path: string; detail: string }
export interface CheckedTree {
  /** The tree as `{ type, ...props, children? }` objects, or null when there is no usable root. */
  root: Record<string, unknown> | null;
  issues: SignatureIssue[];
  /** Components in the tree. */
  count: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const isTupleLike = (v: unknown): v is unknown[] => Array.isArray(v) && v.length > 0 && typeof v[0] === "string";
/** A plain object whose keys are all argument names of the signature: named arguments, wherever it sits in the tuple. */
const isPropsObj = (v: unknown, sig: Signature): v is Obj => {
  if (!v || typeof v !== "object" || Array.isArray(v) || "type" in (v as object)) return false;
  const keys = Object.keys(v as object);
  return keys.length > 0 && keys.every((k) => sig.args.some((a) => a.name === k && a.type !== "object"));
};
const kindOf = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? (isTupleLike(v) ? `component ${String(v[0]).slice(0, 30)}` : "list") : typeof v);
export const fits = (v: unknown, t: ArgType | undefined): boolean => {
  switch (t ?? "any") {
    case "string": return typeof v === "string";
    case "number": return typeof v === "number" && Number.isFinite(v);
    case "scalar": return typeof v === "string" || (typeof v === "number" && Number.isFinite(v));
    case "boolean": return typeof v === "boolean";
    case "array": return Array.isArray(v); // a data slot: ["Jul","Aug"] is data here, not a component
    case "object": return isObj(v);
    case "node": return isTupleLike(v);
    case "nodes": return Array.isArray(v) && !isTupleLike(v);
    default: return true;
  }
};

// ---------------------------------------------------------------- extraction

/**
 * The first JSON value in a model's answer: thinking, code fences and prose around it are ignored. Returns `{ error }` when there
 * is no JSON value or it does not parse (for example, the answer was cut off).
 */
export function extractUiJson(text: string): { value?: unknown; error?: string } {
  let t = String(text ?? "");
  if (t.includes("</think>")) t = t.replace(/^[\s\S]*?<\/think>\s*/, "");
  const fence = /```(?:json|jsonc)?\s*\n([\s\S]*?)```/i.exec(t);
  if (fence) t = fence[1]!;
  const start = t.search(/[[{]/);
  if (start < 0) return { error: "no JSON value" };
  // Find the end of the value that starts here, respecting strings, so trailing prose is ignored.
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < t.length; i++) {
    const c = t[i]!;
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === "\"") inStr = false; continue; }
    if (c === "\"") inStr = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  if (end < 0) return { error: "unterminated JSON (cut off?)" };
  try {
    return { value: JSON.parse(t.slice(start, end)) };
  } catch (e) {
    return { error: String((e as Error).message).slice(0, 80) };
  }
}

// ---------------------------------------------------------------- strict check

/** Validate a tuple tree against a catalogue and expand it to `{ type, ...props }` objects. Every problem is reported, none thrown. */
/** Form controls also take these by name in a trailing object: the submitted field name and validation (see the renderer's ruleAttrs). */
const FIELD_COMPONENTS = new Set(["Input", "Textarea", "Select", "Checkbox", "Switch", "Slider", "RadioGroup", "InputOTP", "DatePicker"]);
const FIELD_NAMED = new Set(["name", "rules", "required", "minLength", "maxLength", "hint", "description"]);

export function checkUiTuples(value: unknown, set: SignatureSet): CheckedTree {
  const issues: SignatureIssue[] = [];
  let count = 0;
  const push = (cls: SignatureIssueClass, path: string, detail: string) => { issues.push({ cls, path, detail }); };

  const node = (v: unknown, path: string, allowed?: readonly string[]): Obj | null => {
    if (!isTupleLike(v)) { push("signature-mismatch", path, `expected a component, got ${kindOf(v)}`); return null; }
    const sig = set.get(v[0] as string);
    if (!sig) { push("hallucinated-component", path, String(v[0]).slice(0, 40)); return null; }
    if (allowed && !allowed.includes(sig.name)) push("slot-mismatch", path, `${sig.name} is not accepted here`);
    count++;
    const here = `${path}${sig.name}`;
    let args = v.slice(1);
    // A trailing object holds named arguments, unless the slot it lands in takes an object.
    let named: Obj | null = null;
    const last = args[args.length - 1];
    if (isObj(last) && sig.args[args.length - 1]?.type !== "object") { named = last; args = args.slice(0, -1); }
    const kids: Obj[] = [];
    const positional: unknown[] = [];
    for (const a of args) {
      if (isPropsObj(a, sig)) { named = { ...(named ?? {}), ...a }; continue; }
      const kidList = Array.isArray(a) && a.length > 0 && a.every((x) => (isTupleLike(x) && set.has(x[0] as string)) || (isObj(x) && "type" in x));
      const dataArg = Array.isArray(a) && !(isTupleLike(a) && set.has(a[0] as string)) && !kidList && sig.args.slice(positional.length).some((x) => x.type === "array");
      if (sig.children && Array.isArray(a) && !dataArg) {
        for (const c of isTupleLike(a) ? [a] : a) { const k = node(c, `${here}>`); if (k) kids.push(k); }
      } else if (sig.inject && isTupleLike(a) && set.has(a[0] as string) && !sig.args.slice(positional.length).some((x) => x.req)) { const k = node(a, `${here}>`); if (k) kids.push(k); }
      else positional.push(a);
    }
    // Trailing nulls are skipped slots, as the renderer reads them, so only real values count toward the arity.
    while (positional.length > sig.args.length && (positional[positional.length - 1] === null || positional[positional.length - 1] === undefined)) positional.pop();
    if (positional.length > sig.args.length) push("signature-mismatch", here, `${positional.length} arguments, takes ${sig.args.length}`);
    const out: Obj = { type: sig.name };
    sig.args.forEach((spec, j) => {
      const val = named && spec.name in named ? named[spec.name] : positional[j];
      if (val === undefined || val === null) { if (spec.req) push("required-field", `${here}.${spec.name}`, "missing"); return; }
      out[spec.name] = arg(val, spec, `${here}.${spec.name}`);
    });
    if (named) for (const k of Object.keys(named)) if (!sig.args.some((a) => a.name === k) && !(FIELD_COMPONENTS.has(sig.name) && FIELD_NAMED.has(k))) push("signature-mismatch", `${here}.${k}`, "unknown argument");
    if (kids.length) out.children = kids;
    return out;
  };

  const entries = (val: unknown[], shape: readonly ArgSpec[], path: string): unknown[] => val.map((it, k) => {
    const at = `${path}[${k}]`;
    const fields = itemFields(it, shape);
    if (!fields) { push("signature-mismatch", at, `expected an entry, got ${kindOf(it)}`); return it; }
    if (fields.extra) push("signature-mismatch", at, `${fields.extra} values more than the ${shape.length} it takes`);
    const out: Obj = {};
    for (const spec of shape) {
      const v = fields.values[spec.name];
      if (v === undefined || v === null || (spec.type === "nodes" && Array.isArray(v) && !v.length)) { if (spec.req) push("required-field", `${at}.${spec.name}`, "missing"); continue; }
      out[spec.name] = arg(v, spec, `${at}.${spec.name}`);
    }
    return out;
  });

  const arg = (val: unknown, spec: ArgSpec, path: string): unknown => {
    const t = spec.type ?? "any";
    if (t === "array" && spec.item && Array.isArray(val)) return entries(val, spec.item, path);
    if (t === "node") return node(val, `${path}:`, spec.allowed);
    if (t === "nodes") {
      if (!fits(val, "nodes")) { push("signature-mismatch", path, `expected a list of components, got ${kindOf(val)}`); return undefined; }
      return (val as unknown[]).map((c, k) => node(c, `${path}[${k}]:`, spec.allowed)).filter(Boolean);
    }
    // A number written as a string ("2") is what the renderer reads anyway.
    if (t === "number" && typeof val === "string" && /^-?\d+(\.\d+)?$/.test(val.trim())) return Number(val);
    if (!fits(val, t)) { push("signature-mismatch", path, `expected ${t}, got ${kindOf(val)}`); return val; }
    if (spec.enum && typeof val === "string" && !spec.enum.includes(val)) push("enum-mismatch", path, val.slice(0, 40));
    return val;
  };

  // A list of components at the root is a Stack of them, as the renderer draws it.
  if (Array.isArray(value) && value.length > 0 && !isTupleLike(value) && value.every((x) => isTupleLike(x) && set.has(x[0] as string))) value = ["Stack", ...value];
  if (!isTupleLike(value)) {
    push("root-missing", "", `root is ${kindOf(value)}, not a component`);
    return { root: null, issues, count };
  }
  if (!set.has(value[0] as string)) {
    push("root-missing", "", `unknown root component ${String(value[0]).slice(0, 40)}`);
    return { root: null, issues, count };
  }
  const root = node(value, "");
  return { root, issues, count };
}

/**
 * An array entry's fields by name, from a tuple (by position, a last `nodes` field taking the rest, with lists of components
 * flattened) or from an object (by name). `extra` counts tuple values past the shape. Null for anything else.
 */
function itemFields(it: unknown, shape: readonly ArgSpec[]): { values: Obj; extra: number } | null {
  if (isObj(it)) return { values: it, extra: 0 };
  if (!Array.isArray(it)) return null;
  const restAt = shape[shape.length - 1]?.type === "nodes" ? shape.length - 1 : -1;
  const values: Obj = {};
  shape.forEach((spec, j) => {
    values[spec.name] = j === restAt ? it.slice(j).flatMap((c) => (Array.isArray(c) && !isTupleLike(c) ? c : [c])) : it[j];
  });
  return { values, extra: restAt < 0 ? Math.max(0, it.length - shape.length) : 0 };
}

/** Extract and check in one step. A missing or broken JSON value is a `malformed-syntax` issue. */
export function parseUiTuples(text: string, set: SignatureSet): CheckedTree {
  const { value, error } = extractUiJson(text);
  if (error) return { root: null, issues: [{ cls: "malformed-syntax", path: "", detail: error }], count: 0 };
  return checkUiTuples(value, set);
}

// ---------------------------------------------------------------- forgiving conversion

/**
 * One tuple to one ordinary node, for the renderer: `["Card", "Plan", ["Stat", ...]]` becomes `{ type: "Card", title: "Plan",
 * children: [["Stat", ...]] }` (children stay as written; the normaliser walks them). When an optional argument was skipped
 * without a `null`, a value that does not fit its place moves to the next place it fits. Returns null when `v` is not a tuple of
 * a known component.
 */
export function tupleToNode(v: unknown, set: SignatureSet, resolve: (name: string) => string | undefined = (x) => (set.has(x) ? x : undefined)): Obj | null {
  if (!isTupleLike(v)) return null;
  const name = resolve(v[0] as string);
  const sig = name ? set.get(name) : undefined;
  if (!sig) return null;
  let args = v.slice(1);
  const out: Obj = { type: sig.name };
  const last = args[args.length - 1];
  let named: Obj | null = null;
  if (isObj(last) && !("type" in last) && sig.args[args.length - 1]?.type !== "object") { named = last; args = args.slice(0, -1); }
  const kids: unknown[] = [];
  let j = 0;
  for (const a of args) {
    // A props object anywhere in the tuple (["Stack",{"gap":"lg"},...children], as in JSX) sets arguments by name when every key is one.
    if (isPropsObj(a, sig)) { named = { ...(named ?? {}), ...a }; continue; }
    // A container's data arrays (a Lab's controls) are arguments while an array argument is still open; component tuples stay children.
    const kidList = Array.isArray(a) && a.length > 0 && a.every((x) => (isTupleLike(x) && resolve(x[0] as string)) || (isObj(x) && "type" in x));
    const dataArg = Array.isArray(a) && !(isTupleLike(a) && resolve(a[0] as string)) && !kidList && sig.args.slice(j).some((x) => x.type === "array");
    if (sig.children && !dataArg && (Array.isArray(a) || (isObj(a) && "type" in a))) { if (isTupleLike(a) && resolve(a[0] as string) || isObj(a)) kids.push(a); else kids.push(...(a as unknown[])); continue; }
    // any component hosts injected children: a component tuple (or a typed object) after its arguments is a child, never an argument,
    // but only once every required argument has its value, so data that happens to start with a component's name
    // (a Table's column headers ["Task","Owner"]) is never mistaken for a child
    if (sig.inject && ((isTupleLike(a) && resolve(a[0] as string)) || (isObj(a) && "type" in a)) && !sig.args.slice(j).some((x) => x.req)) { kids.push(a); continue; }
    if (a === null || a === undefined) { j++; continue; }
    // A number written as a string ("1" for a Heading level) fills the number slot it was written in, never the next string slot.
    if (typeof a === "string" && sig.args[j]?.type === "number" && /^-?\d+(\.\d+)?$/.test(a.trim())) { out[sig.args[j]!.name] = Number(a); j++; continue; }
    // Skipped optionals: move forward to the first place this value fits.
    let k = j;
    while (k < sig.args.length && !fits(a, sig.args[k]!.type)) k++;
    if (k >= sig.args.length) k = j; // nothing fits: keep the written position
    if (k < sig.args.length) out[sig.args[k]!.name] = a;
    j = k + 1;
  }
  if (named) Object.assign(out, named);
  if (kids.length) out.children = kids;
  return expandItems(out, set);
}

/** An item tuple to an object by position; component tuples after its fields are the item's own children (a Button inside a step). */
const isNodeObj = (x: unknown): boolean => isObj(x) && typeof x.type === "string" && /^[A-Z][A-Za-z0-9]{1,36}$/.test(x.type);
const pair = (it: unknown, keys: string[]): unknown => {
  if (!Array.isArray(it)) return it;
  // A last plain object sets anything by name, as in component tuples: ["rate","Rate",{"type":"slider","min":2,"max":9}].
  const last = it[it.length - 1];
  const named: Obj = it.length > 1 && isObj(last) && !isNodeObj(last) ? { ...last } : {};
  const pos = Object.keys(named).length ? it.slice(0, -1) : it;
  if ("type" in named && keys.includes("kind")) { named.kind ??= named.type; delete named.type; }
  const out: Obj = { ...named, ...Object.fromEntries(keys.map((k, i) => [k, pos[i]]).filter(([, x]) => x !== undefined)) };
  const kids = pos.slice(keys.length).filter((x) => (isTupleLike(x) && /^[A-Z][A-Za-z0-9]{1,36}$/.test(x[0] as string)) || isNodeObj(x));
  if (kids.length) out.children = kids;
  return out;
};
/** Item lists written as tuples too: `[["Region","EU"]]` key-values, `[["Revenue",[1,2,3]]]` chart series, and so on. */
export function expandItems(o: Obj, set: SignatureSet = UI_SIGNATURE_SET): Obj {
  const map = (key: string, keys: string[]) => { if (Array.isArray(o[key])) o[key] = (o[key] as unknown[]).map((it) => pair(it, keys)); };
  // Arguments whose signature describes its entries (see ArgSpec.item): tuple entries become objects, component lists flattened.
  for (const spec of set.get(o.type as string)?.args ?? []) {
    const shape = spec.item;
    if (shape && Array.isArray(o[spec.name])) o[spec.name] = (o[spec.name] as unknown[]).map((it) => (isTupleLike(it) ? itemFields(it, shape)!.values : it));
  }
  const extra = EXTRA_ITEM_KEYS[o.type as string];
  if (extra) map(extra[0], extra[1]);
  switch (o.type) {
    case "KeyValue": map("items", ["key", "value", "icon"]); break;
    case "Timeline": map("items", ["when", "title", "text", "tone"]); break;
    case "Steps": map("items", ["title", "text", "status"]); break;
    case "Accordion": map("items", ["title", "text"]); break;
    case "Form": map("fields", ["name", "label", "kind", "options", "value", "format"]); map("results", ["label", "expr", "format"]); map("buttons", ["label", "ask", "variant"]); break;
    case "Lab": map("controls", ["name", "label", "kind", "options", "value", "unit"]); map("readouts", ["key", "label", "unit", "tone"]); break;
    case "RadioGroup": map("options", ["label", "hint"]); break;
    case "Flowchart": map("nodes", ["id", "title", "text"]); break;
    case "Chart": if (Array.isArray(o.series)) o.series = o.series.map((it) => (Array.isArray(it) && typeof it[0] === "string" && Array.isArray(it[1]) ? { name: it[0], values: it[1] } : it)); break;
  }
  return o;
}

// ---------------------------------------------------------------- prompt

const argLine = (a: ArgSpec, unions: Map<string, string>): string => {
  const opt = a.req ? "" : "?";
  if (a.hint) return `${a.name}${opt}:${a.hint}`;
  if (a.enum) return `${a.name}${opt}:${a.enum.join("|")}`;
  if ((a.type === "node" || a.type === "nodes") && a.allowed) {
    const key = a.allowed.join("|");
    const u = unions.get(key) ?? (a.allowed.length > 1 ? `(${key})` : key);
    return `${a.name}${opt}:${u}${a.type === "nodes" ? "[]" : ""}`;
  }
  const t = a.type && a.type !== "any" && a.type !== "string" && a.type !== "scalar" ? `:${a.type}` : "";
  return `${a.name}${opt}${t}`;
};

/**
 * A catalogue as prompt text: one line per component, `Name(arg, opt?, kind?:a|b, items:Child[])`. Child unions used more than
 * once or longer than four names are printed once as named types (`Block = A|B|C`), each built on the largest smaller one.
 */
export function buildSignaturePrompt(sigs: readonly Signature[], options: { groups?: { name: string; components: string[]; notes?: string[] }[] } = {}): string {
  const lists = new Map<string, string[]>();
  const uses = new Map<string, number>();
  for (const sig of sigs) for (const a of sig.args) if (a.allowed && a.allowed.length > 1) { const k = a.allowed.join("|"); lists.set(k, [...a.allowed]); uses.set(k, (uses.get(k) ?? 0) + 1); }
  const named = [...lists.entries()].filter(([k, l]) => (uses.get(k) ?? 0) > 1 || l.length > 4).sort((a, b) => a[1].length - b[1].length);
  const unions = new Map<string, string>();
  const typeLines: string[] = [];
  named.forEach(([k, list], i) => {
    const name = `T${i + 1}`;
    // Largest named union this one contains.
    let base: [string, string[]] | undefined;
    for (const [bk, bl] of named.slice(0, i)) if (bl.every((x) => list.includes(x)) && (!base || bl.length > base[1].length)) base = [bk, bl];
    const rest = base ? list.filter((x) => !base![1].includes(x)) : list;
    typeLines.push(`${name} = ${[...(base ? [unions.get(base[0])!] : []), ...rest].join("|")}`);
    unions.set(k, name);
  });
  const line = (sig: Signature) => `${sig.name}${sig.children ? "*" : ""}(${sig.args.map((a) => argLine(a, unions)).join(", ")})${sig.desc ? ` ${sig.desc}` : ""}`;
  const byName = new Map(sigs.map((sig) => [sig.name, sig]));
  const body = options.groups
    ? options.groups.map((g) => [`# ${g.name}`, ...g.components.map((c) => byName.get(c)).filter((x): x is Signature => !!x).map(line), ...(g.notes ?? [])].join("\n")).join("\n")
    : sigs.map(line).join("\n");
  return (typeLines.length ? `Child types:\n${typeLines.join("\n")}\n\n` : "") + body;
}

// ---------------------------------------------------------------- Netra's catalogue

const TONE = ["info", "good", "warn", "bad", "muted"] as const;
const GAP = ["xs", "sm", "md", "lg", "xl"] as const;
const a = (name: string, type: ArgType = "any", extra: Partial<ArgSpec> = {}): ArgSpec => ({ name, type, ...extra });
const r = (name: string, type: ArgType = "any", extra: Partial<ArgSpec> = {}): ArgSpec => ({ name, type, req: true, ...extra });

/** Netra's components as positional signatures (the same components and props as `UI_COMPONENTS`). `*` takes children. */
export const UI_SIGNATURES: Signature[] = [
  { name: "Stack", children: true, args: [a("gap", "string", { enum: GAP }), a("align", "string", { enum: ["start", "center", "end", "stretch"] })] },
  { name: "Row", children: true, args: [a("gap", "string", { enum: GAP }), a("justify", "string", { enum: ["start", "center", "end", "between"] }), a("align", "string")] },
  { name: "Grid", children: true, args: [a("cols", "number"), a("min", "number", { hint: "px number" }), a("gap", "string", { enum: GAP })] },
  { name: "Split", children: true, args: [a("ratio", "string", { enum: ["50/50", "60/40", "40/60", "70/30", "30/70"] }), a("gap", "string", { enum: GAP })] },
  { name: "Card", children: true, args: [a("title", "string"), a("description", "string"), a("badge", "string"), a("icon", "string"), a("tone", "string", { enum: TONE })] },
  { name: "Section", children: true, args: [r("title", "string"), a("description", "string"), a("eyebrow", "string")] },
  { name: "Separator", args: [a("label", "string")] },
  { name: "Heading", args: [r("text", "string"), a("level", "number"), a("eyebrow", "string")] },
  { name: "Text", args: [r("text", "string"), a("tone", "string", { enum: ["default", "muted"] }), a("size", "string", { enum: ["sm", "md", "lg"] })] },
  { name: "Code", args: [r("code", "string"), a("lang", "string"), a("title", "string")] },
  { name: "Quote", args: [r("text", "string"), a("cite", "string")] },
  { name: "Kbd", args: [r("keys", "array", { hint: '["Ctrl","K"]' })] },
  { name: "Badge", args: [r("text", "string"), a("tone", "string", { enum: TONE }), a("variant", "string", { enum: ["soft", "outline", "solid"] }), a("icon", "string")] },
  { name: "Alert", args: [r("text", "string"), a("tone", "string", { enum: ["info", "good", "warn", "bad"] }), a("title", "string"), a("icon", "string")] },
  { name: "Stat", args: [r("label", "string"), r("value", "scalar"), a("delta", "scalar", { hint: "0.12|\"+12%\"" }), a("trend", "array", { hint: "[numbers]" }), a("hint", "string"), a("icon", "string")] },
  { name: "Progress", args: [r("label", "string"), r("value", "number", { hint: "0-100" }), a("tone", "string", { enum: TONE }), a("hint", "string")] },
  { name: "Avatar", args: [r("name", "string"), a("hint", "string"), a("src", "string"), a("size", "string", { enum: ["sm", "md", "lg"] })] },
  { name: "Icon", args: [r("name", "string"), a("tone", "string", { enum: TONE }), a("size", "number")] },
  { name: "Image", args: [r("src", "string"), r("alt", "string"), a("caption", "string"), a("ratio", "string")] },
  { name: "List", args: [r("items", "array", { hint: "[text|{text,icon?,hint?}]" }), a("ordered", "boolean"), a("icon", "string")] },
  { name: "KeyValue", args: [r("items", "array", { hint: "[[key,value]]" })] },
  { name: "Timeline", args: [r("items", "array", { hint: "[[when,title,text?]]" })] },
  { name: "Steps", args: [r("items", "array", { hint: "[text|[title,text?,done|current|todo]]" })] },
  { name: "Empty", args: [r("title", "string"), a("text", "string"), a("icon", "string")] },
  { name: "Table", args: [r("columns", "array", { hint: '[label|{label,format?:number|currency|percent|date|badge}]' }), r("rows", "array", { hint: "[[one plain value per column]]" }), a("caption", "string")] },
  { name: "Chart", args: [r("kind", "string", { enum: ["bar", "line", "area", "pie", "donut", "scatter", "hbar", "stacked"] }), a("labels", "array"), a("series", "array", { hint: "[[name,[numbers]]]" }), a("title", "string"), a("unit", "string"), a("prefix", "string"), a("xLabel", "string"), a("yLabel", "string")] },
  { name: "Button", args: [r("label", "string"), a("ask", "string"), a("variant", "string", { enum: ["primary", "secondary", "outline", "ghost", "tertiary", "soft", "danger"] }), a("href", "string"), a("icon", "string")] },
  { name: "Accordion", args: [r("items", "array", { hint: "[[title,text]]" }), a("multiple", "boolean")] },
  { name: "Tabs", args: [r("tabs", "array", { hint: "[[label,...components]]", item: [r("label", "string"), a("children", "nodes")] })] },
  { name: "Form", args: [r("fields", "array", { hint: "[[name,label,kind?:text|textarea|email|number|select|radio|slider|switch|checkbox|date,options?|[min,max,step?],value?,format?]]" }), a("submit", "object", { hint: '{label,ask:"text {name}"}' }), a("title", "string"), a("results", "array", { hint: "[[label,expr over field names,format?:currency|percent]] e.g. pmt(rate/100/12,years*12,loan)" }), a("chart", "object", { hint: "{expr,x,from,to}" }), a("buttons", "array", { hint: "[[label,ask?,variant?]] besides submit" })] },
  { name: "Flowchart", args: [r("nodes", "array", { hint: "[[id,title,text?]|{id,title,text?,eyebrow?,icon?,tone?,chips?,size?}]" }), r("edges", "array", { hint: '["a>b","a~>b:label"]' }), a("title", "string"), a("dir", "string", { enum: ["down"] }), a("look", "string", { enum: ["clean", "sketch"] })] },
  { name: "Lab", children: true, args: [r("title", "string"), r("code", "string", { hint: '"function draw(ctx,w,h,t,dt,v,s,lab){...; return {key:value}}"' }), a("controls", "array", { hint: "[[name,label,slider|switch|choice|select|number|color|button,[min,max,step]|options?,value?,unit?]]" }), a("readouts", "array", { hint: "[[key,label,unit?,tone?]]" }), a("eyebrow", "string"), a("caption", "string"), a("animate", "boolean")] },
  { name: "Html", args: [r("html", "string"), a("css", "string"), a("js", "string")] },
];

UI_SIGNATURES.push(
  { name: "Slider", args: [r("label", "string"), r("min", "number"), r("max", "number"), a("value", "number"), a("step", "number"), a("format", "string", { enum: ["currency", "percent", "compact", "number"] }), a("ask", "string")] },
  { name: "Select", args: [r("label", "string"), r("options", "array"), a("value", "string"), a("placeholder", "string")] },
  { name: "Input", args: [r("label", "string"), a("placeholder", "string"), a("value", "string"), a("prefix", "string"), a("suffix", "string"), a("kind", "string", { enum: ["text", "email", "url", "tel", "password", "number"] })] },
  { name: "Textarea", args: [r("label", "string"), a("placeholder", "string"), a("rows", "number")] },
  { name: "Switch", args: [r("label", "string"), a("hint", "string"), a("value", "boolean")] },
  { name: "Checkbox", args: [r("label", "string"), a("value", "boolean")] },
  { name: "RadioGroup", args: [r("label", "string"), r("options", "array", { hint: "[label|[label,hint]]" }), a("value", "string")] },
  { name: "InputOTP", args: [r("label", "string"), a("length", "number")] },
  { name: "DatePicker", args: [r("label", "string"), a("value", "string")] },
  ...EXTRA_SIGNATURES,
);

// every non-container component hosts injected children (see Signature.inject)
for (const sig of UI_SIGNATURES) if (!sig.children && sig.name !== "Html") sig.inject = true;

export const UI_SIGNATURE_SET: SignatureSet = signatureSet(UI_SIGNATURES);
