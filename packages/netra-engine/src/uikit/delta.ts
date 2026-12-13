/**
 * Pre-built streaming UI deltas + custom React component catalogue.
 *
 * Lets any host app register custom React components into Netra's catalogue with compact positional signatures (1 line in the
 * system prompt) and stream incremental deltas (`replace`, `add`, `patch`, `append`, `remove`, `done`) to update a live React
 * component tree without re-mounting or re-emitting the whole UI.
 */
import { buildSignaturePrompt, signatureSet, tupleToNode, UI_SIGNATURES, type ArgSpec, type Signature, type SignatureSet } from "./signature.js";
import { buildUiLayoutPrompt } from "./layouts.js";
import type { UiNode } from "./render.js";

export interface CustomUiComponentDef {
  /** PascalCase component name as the model writes it (e.g. `WeatherCard`, `StockTicker`). */
  name: string;
  /** Short one-line description shown in the LLM prompt. */
  description?: string;
  /** Positional arguments for compact tuple syntax: `["WeatherCard", "Tokyo", 18, "Clear"]`. Strings expand to optional ArgSpecs. */
  args?: readonly (ArgSpec | string)[];
  /** Alternative names the model may write. */
  aliases?: readonly string[];
  /** True when this component accepts child UI nodes. */
  children?: boolean;
  /** Default props merged beneath model-supplied props. */
  defaults?: Record<string, unknown>;
}

export interface NormalizedUiComponentDef extends Omit<CustomUiComponentDef, "args"> {
  args: ArgSpec[];
}

export interface UiCatalog {
  readonly defs: readonly NormalizedUiComponentDef[];
  readonly names: ReadonlySet<string>;
  readonly aliases: ReadonlyMap<string, string>;
  readonly signatures: readonly Signature[];
  readonly signatureSet: SignatureSet;
  readonly defaults: ReadonlyMap<string, Record<string, unknown>>;
  /** Compact signature prompt combining Netra's built-ins, spatial layouts, and your custom components (plus optional delta instructions). */
  prompt(options?: { includeBuiltins?: boolean; includeLayouts?: boolean; deltas?: boolean }): string;
}

const VALID_NAME = /^[A-Z][A-Za-z0-9]{1,36}$/;

/** Define a custom React component for Netra's generative UI catalogue. */
export function defineUiComponent(def: CustomUiComponentDef): NormalizedUiComponentDef {
  const name = String(def.name ?? "").trim();
  if (!VALID_NAME.test(name)) {
    throw new Error(`Invalid UI component name "${name}": use PascalCase letters and digits (e.g. WeatherCard).`);
  }
  const args: ArgSpec[] = (def.args ?? []).map((item) =>
    typeof item === "string" ? { name: item.replace(/\?$/, ""), req: !item.endsWith("?") } : item,
  );
  return {
    name,
    description: def.description?.trim(),
    args,
    aliases: def.aliases ? def.aliases.map((a) => String(a).trim()).filter(Boolean) : [],
    children: Boolean(def.children),
    defaults: def.defaults ? { ...def.defaults } : undefined,
  };
}

/** Build a typed catalogue of custom components that merges cleanly with Netra's built-in signatures. */
export function createUiCatalog(defs: readonly CustomUiComponentDef[]): UiCatalog {
  const normalized = defs.map(defineUiComponent);
  const names = new Set<string>();
  const aliases = new Map<string, string>();
  const defaults = new Map<string, Record<string, unknown>>();
  const customSigs: Signature[] = [];

  for (const d of normalized) {
    names.add(d.name);
    aliases.set(d.name.toLowerCase(), d.name);
    for (const al of d.aliases ?? []) aliases.set(al.toLowerCase(), d.name);
    if (d.defaults) defaults.set(d.name, d.defaults);
    customSigs.push({
      name: d.name,
      args: d.args ?? [],
      children: d.children,
      desc: d.description,
    });
  }

  const allSigs: Signature[] = [...UI_SIGNATURES, ...customSigs];
  const mergedSet = signatureSet(allSigs);

  return {
    defs: normalized,
    names,
    aliases,
    signatures: customSigs,
    signatureSet: mergedSet,
    defaults,
    prompt(options = {}) {
      const { includeBuiltins = true, includeLayouts = true, deltas = false } = options;
      const parts: string[] = [];
      if (customSigs.length) {
        parts.push("REGISTERED REACT COMPONENTS (reuse these FIRST when they fit; place them inside spatial layouts like Split, TopSplit or Bento):");
        parts.push(
          customSigs
            .map((sig) => {
              const args = sig.args.map((a) => `${a.name}${a.req ? "" : "?"}${a.hint ? `:${a.hint}` : a.type && a.type !== "any" ? `:${a.type}` : ""}`).join(", ");
              return `- ${sig.name}(${args})${sig.desc ? `: ${sig.desc}` : ""}`;
            })
            .join("\n"),
        );
      }
      if (includeLayouts) {
        parts.push("PREDEFINED SPATIAL LAYOUTS (place reusable components in top, left, right, or bento regions without writing CSS):\n" + buildUiLayoutPrompt());
      }
      if (includeBuiltins) {
        parts.push("BUILT-IN PRIMITIVES (use before writing any custom HTML):\n" + buildSignaturePrompt(UI_SIGNATURES));
      }
      if (deltas) {
        parts.push(
          'STREAMING DELTAS (NDJSON, one op per line to build or update in place):\n' +
            '- ["replace", tree]  set the whole UI tree\n' +
            '- ["add", parentId, node, index?]  insert a child (use null/"" for root)\n' +
            '- ["patch", id, {prop: value}]  update props of an existing node without remounting\n' +
            '- ["append", id, prop, value]  append a row/item/chunk to an array or string prop\n' +
            '- ["remove", id]  remove a node by id\n' +
            '- ["done"]  signal stream end',
        );
      }
      return parts.join("\n\n");
    },
  };
}

// ------------------------------------------------------------------ deltas

export type UiDelta =
  | { op: "replace"; tree: unknown }
  | { op: "add"; parentId?: string | null; node: unknown; index?: number }
  | { op: "patch"; id: string; props: Record<string, unknown> }
  | { op: "append"; id: string; prop: string; value: unknown }
  | { op: "remove"; id: string }
  | { op: "done" }
  | readonly ["replace", unknown]
  | readonly ["add", string | null, unknown, number?]
  | readonly ["patch", string, Record<string, unknown>]
  | readonly ["append", string, string, unknown]
  | readonly ["remove", string]
  | readonly ["done"];

export interface NormalizedUiDelta {
  op: "replace" | "add" | "patch" | "append" | "remove" | "done";
  tree?: unknown;
  parentId?: string | null;
  node?: unknown;
  index?: number;
  id?: string;
  props?: Record<string, unknown>;
  prop?: string;
  value?: unknown;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function safeObject(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (!FORBIDDEN_KEYS.has(k)) out[k] = val;
  }
  return out;
}

/** Normalize tuple or object delta syntax into one canonical op. Returns null for invalid inputs. */
export function normalizeUiDelta(raw: unknown): NormalizedUiDelta | null {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    const op = typeof raw[0] === "string" ? raw[0].toLowerCase() : "";
    if (op === "replace" && raw.length >= 2) return { op: "replace", tree: raw[1] };
    if (op === "add" && raw.length >= 3) return { op: "add", parentId: raw[1] == null ? null : String(raw[1]), node: raw[2], index: typeof raw[3] === "number" ? raw[3] : undefined };
    if (op === "patch" && typeof raw[1] === "string" && raw[2] && typeof raw[2] === "object") return { op: "patch", id: raw[1], props: safeObject(raw[2]) };
    if (op === "append" && typeof raw[1] === "string" && typeof raw[2] === "string" && raw.length >= 4) return { op: "append", id: raw[1], prop: raw[2], value: raw[3] };
    if (op === "remove" && typeof raw[1] === "string") return { op: "remove", id: raw[1] };
    if (op === "done") return { op: "done" };
    return null;
  }
  if (typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const op = typeof o.op === "string" ? o.op.toLowerCase() : "";
    if (op === "replace" && "tree" in o) return { op: "replace", tree: o.tree };
    if (op === "add" && "node" in o) return { op: "add", parentId: o.parentId == null ? null : String(o.parentId), node: o.node, index: typeof o.index === "number" ? o.index : undefined };
    if (op === "patch" && typeof o.id === "string" && o.props && typeof o.props === "object") return { op: "patch", id: o.id, props: safeObject(o.props) };
    if (op === "append" && typeof o.id === "string" && typeof o.prop === "string" && "value" in o) return { op: "append", id: o.id, prop: o.prop, value: o.value };
    if (op === "remove" && typeof o.id === "string") return { op: "remove", id: o.id };
    if (op === "done") return { op: "done" };
  }
  return null;
}

export interface DeltaApplyOptions {
  normalizeNode?: (raw: unknown) => UiNode | null;
  catalog?: UiCatalog;
}

function defaultNormalizeNode(raw: unknown, catalog?: UiCatalog): UiNode | null {
  if (!raw) return null;
  if (Array.isArray(raw) && typeof raw[0] === "string") {
    const sigs = catalog?.signatureSet ?? signatureSet(UI_SIGNATURES);
    const resolve = (name: string) => catalog?.aliases.get(name.toLowerCase()) ?? name;
    const expanded = tupleToNode(raw, sigs, resolve);
    if (expanded) return defaultNormalizeNode(expanded, catalog);
    return null;
  }
  if (typeof raw !== "object") return null;
  const o = safeObject(raw);
  const rawType = typeof o.type === "string" ? o.type : typeof o.component === "string" ? o.component : "";
  if (!rawType) return null;
  const canonical = catalog?.aliases.get(rawType.toLowerCase()) ?? rawType;
  const defs = catalog?.defaults.get(canonical);
  const out: UiNode = { ...(defs ?? {}), ...o, type: canonical };
  if (Array.isArray(o.children)) {
    out.children = o.children.map((c) => defaultNormalizeNode(c, catalog)).filter((c): c is UiNode => Boolean(c));
  }
  return out;
}

const MAX_DELTA_DEPTH = 12;

function insertChild(children: UiNode[] | undefined, child: UiNode, index?: number): UiNode[] {
  const list = children ? [...children] : [];
  if (index !== undefined && Number.isFinite(index) && index >= 0 && index <= list.length) {
    list.splice(Math.floor(index), 0, child);
  } else {
    list.push(child);
  }
  return list;
}

function mapTree(node: UiNode, fn: (n: UiNode) => UiNode | null, depth = 0): UiNode | null {
  if (depth > MAX_DELTA_DEPTH) return node;
  const updated = fn(node);
  if (!updated) return null;
  let changed = updated !== node;
  let nextChildren = updated.children;
  if (Array.isArray(updated.children)) {
    const mapped: UiNode[] = [];
    for (const c of updated.children) {
      const m = mapTree(c, fn, depth + 1);
      if (m !== c) changed = true;
      if (m) mapped.push(m);
    }
    if (changed) nextChildren = mapped;
  }
  let nextTabs = updated.tabs;
  if (updated.type === "Tabs" && Array.isArray(updated.tabs)) {
    let tabsChanged = false;
    const mappedTabs = updated.tabs.map((t) => {
      if (!t || typeof t !== "object") return t;
      const to = t as Record<string, unknown>;
      if (!Array.isArray(to.children)) return t;
      let tcChanged = false;
      const kids: UiNode[] = [];
      for (const c of to.children as UiNode[]) {
        const m = mapTree(c, fn, depth + 2);
        if (m !== c) tcChanged = true;
        if (m) kids.push(m);
      }
      if (!tcChanged) return t;
      tabsChanged = true;
      return { ...to, children: kids };
    });
    if (tabsChanged) { changed = true; nextTabs = mappedTabs; }
  }
  if (!changed) return node;
  const clone: UiNode = { ...updated };
  if (nextChildren !== undefined) clone.children = nextChildren;
  if (nextTabs !== undefined) clone.tabs = nextTabs;
  return clone;
}

/** Apply a single UI delta immutably, preserving untouched subtree identities for React. */
export function applyUiDelta(tree: UiNode | null, rawDelta: UiDelta | unknown, options: DeltaApplyOptions = {}): UiNode | null {
  const delta = normalizeUiDelta(rawDelta);
  if (!delta || delta.op === "done") return tree;
  const norm = options.normalizeNode ?? ((x: unknown) => defaultNormalizeNode(x, options.catalog));

  if (delta.op === "replace") {
    return norm(delta.tree);
  }

  if (delta.op === "add") {
    const child = norm(delta.node);
    if (!child) return tree;
    if (!tree) return child;
    if (!delta.parentId || delta.parentId === "root" || delta.parentId === tree.id) {
      if (tree.type === "Stack" || tree.type === "Grid" || tree.type === "Row" || tree.type === "Card" || tree.type === "Section" || options.catalog?.names.has(tree.type)) {
        return { ...tree, children: insertChild(tree.children, child, delta.index) };
      }
      return { type: "Stack", id: "root", children: insertChild([tree], child, delta.index) };
    }
    let inserted = false;
    const next = mapTree(tree, (n) => {
      if (n.id === delta.parentId) {
        inserted = true;
        return { ...n, children: insertChild(n.children, child, delta.index) };
      }
      return n;
    });
    return inserted ? next : tree;
  }

  if (delta.op === "patch" && tree && delta.id && delta.props) {
    const patchProps = delta.props;
    return mapTree(tree, (n) => {
      if (n.id !== delta.id) return n;
      const merged: UiNode = { ...n, ...patchProps };
      if ("children" in patchProps && Array.isArray(patchProps.children)) {
        merged.children = patchProps.children.map((c) => norm(c)).filter((c): c is UiNode => Boolean(c));
      }
      return merged;
    });
  }

  if (delta.op === "append" && tree && delta.id && delta.prop && !FORBIDDEN_KEYS.has(delta.prop)) {
    return mapTree(tree, (n) => {
      if (n.id !== delta.id) return n;
      const prop = delta.prop!;
      const cur = n[prop];
      if (prop === "children") {
        const added = norm(delta.value);
        return added ? { ...n, children: insertChild(n.children, added) } : n;
      }
      if (typeof cur === "string" && typeof delta.value === "string") {
        return { ...n, [prop]: cur + delta.value };
      }
      if (Array.isArray(cur)) {
        const items = Array.isArray(delta.value) && prop !== "rows" ? delta.value : [delta.value];
        return { ...n, [prop]: [...cur, ...items] };
      }
      if (cur === undefined) {
        return { ...n, [prop]: typeof delta.value === "string" ? delta.value : [delta.value] };
      }
      return n;
    });
  }

  if (delta.op === "remove" && tree && delta.id) {
    if (tree.id === delta.id) return null;
    return mapTree(tree, (n) => (n.id === delta.id ? null : n));
  }

  return tree;
}

/** Apply an ordered list of UI deltas immutably. */
export function applyUiDeltas(tree: UiNode | null, deltas: readonly (UiDelta | unknown)[], options: DeltaApplyOptions = {}): UiNode | null {
  let cur = tree;
  for (const d of deltas) cur = applyUiDelta(cur, d, options);
  return cur;
}

/** Parse one NDJSON delta line (ignores blank lines, comments, and markdown code fences). */
export function parseUiDeltaLine(line: string): NormalizedUiDelta | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("```") || trimmed.startsWith("//")) return null;
  try {
    return normalizeUiDelta(JSON.parse(trimmed));
  } catch {
    return null;
  }
}

export interface UiDeltaStreamState {
  tree: UiNode | null;
  version: number;
  applied: number;
  streaming: boolean;
}

/**
 * Stateful streaming reducer for incremental UI deltas (NDJSON text chunks or structured ops).
 * Safe to feed token-by-token from any SSE / ReadableStream / WebSocket.
 */
export class UiDeltaStream {
  private buf = "";
  private _tree: UiNode | null;
  private _version = 0;
  private _applied = 0;
  private _streaming = true;
  private readonly options: DeltaApplyOptions;

  constructor(initial: UiNode | null = null, options: DeltaApplyOptions = {}) {
    this._tree = initial;
    this.options = options;
  }

  get state(): UiDeltaStreamState {
    return { tree: this._tree, version: this._version, applied: this._applied, streaming: this._streaming };
  }

  /** Push a raw text chunk (may contain partial lines or multiple NDJSON delta lines). */
  push(chunk: string): UiDeltaStreamState {
    if (!chunk) return this.state;
    this.buf += chunk;
    const lines = this.buf.split(/\r?\n/);
    this.buf = lines.pop() ?? "";
    for (const line of lines) {
      const delta = parseUiDeltaLine(line);
      if (delta) this.apply(delta);
    }
    return this.state;
  }

  /** Apply one structured delta directly. */
  apply(delta: UiDelta | NormalizedUiDelta): UiDeltaStreamState {
    const norm = normalizeUiDelta(delta);
    if (!norm) return this.state;
    if (norm.op === "done") {
      this._streaming = false;
      this._version++;
      return this.state;
    }
    const next = applyUiDelta(this._tree, norm, this.options);
    this._tree = next;
    this._applied++;
    this._version++;
    return this.state;
  }

  /** Flush any trailing buffered line and mark streaming complete. */
  finish(): UiDeltaStreamState {
    if (this.buf.trim()) {
      const delta = parseUiDeltaLine(this.buf);
      this.buf = "";
      if (delta) this.apply(delta);
    }
    this._streaming = false;
    this._version++;
    return this.state;
  }

  reset(initial: UiNode | null = null): UiDeltaStreamState {
    this.buf = "";
    this._tree = initial;
    this._applied = 0;
    this._streaming = true;
    this._version++;
    return this.state;
  }
}
