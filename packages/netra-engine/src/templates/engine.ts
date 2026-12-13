/**
 * NTL, the Netra template language: a tiny, deterministic, dependency-free
 * component engine. A template is designed ONCE (by the model or the host) and
 * then rendered any number of times from JSON, with zero model tokens.
 *
 *   {{path}}                      escaped value (dot paths, array indexes: a.b.0.c)
 *   {{path | currency:EUR}}       formatter pipeline (see FORMATTERS)
 *   {{#each items}}...{{/each}}   repeat; inside: {{this}}, {{@index}}, {{@n}}, {{@first}}, {{@last}}, {{@delay}}
 *   {{#if a > 3}}...{{else}}...{{/if}}   (== != > < >= <=; or plain truthiness)
 *   {{#unless path}}...{{/unless}}
 *
 * Design rules: no code evaluation, ever (the model's template is untrusted);
 * every value is HTML-escaped; output and loop sizes are capped; rendering never
 * throws. Templates compile to a small AST that is cached, so repeated renders
 * are a single linear walk over the tree.
 */

import { renderIcon, withIconSets, type IconSet } from "../icons/registry.js";
import { prepareTemplateData } from "./builtins.js";
import { renderUi } from "../uikit/render.js";

export type TemplateNode =
  | { t: "text"; v: string }
  | { t: "var"; path: string; fmts: Formatter[] }
  | { t: "each"; path: string; body: TemplateNode[] }
  | { t: "if"; cond: Condition; then: TemplateNode[]; else: TemplateNode[]; negate: boolean };

export interface Formatter {
  name: string;
  args: string[];
}

export interface Condition {
  path: string;
  op?: "==" | "!=" | ">" | "<" | ">=" | "<=";
  value?: string | number | boolean | null;
}

export interface CompiledTemplate {
  nodes: TemplateNode[];
  /** Dot paths the template reads, for tooling and data validation. */
  fields: string[];
}

export interface RenderLimits {
  /** Max characters of output. */
  maxOutput: number;
  /** Max total loop iterations across the whole render. */
  maxIterations: number;
  /** Max nesting of `each`. */
  maxDepth: number;
}

export const DEFAULT_RENDER_LIMITS: RenderLimits = {
  maxOutput: 400_000,
  maxIterations: 2_000,
  maxDepth: 6,
};

const TAG = /\{\{\s*([\s\S]*?)\s*\}\}/g;

export class TemplateSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TemplateSyntaxError";
  }
}

// ---------------------------------------------------------------- compile

function parseLiteral(raw: string): string | number | boolean | null {
  const s = raw.trim();
  if (s === "true") return true;
  if (s === "false") return false;
  if (s === "null") return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  const quoted = /^(["'])([\s\S]*)\1$/.exec(s);
  return quoted ? (quoted[2] ?? "") : s;
}

function parseCondition(expr: string): Condition {
  const m = /^(.+?)\s*(==|!=|>=|<=|>|<)\s*(.+)$/.exec(expr.trim());
  if (!m) return { path: expr.trim() };
  return { path: (m[1] ?? "").trim(), op: m[2] as Condition["op"], value: parseLiteral(m[3] ?? "") };
}

function parseFormatters(parts: string[]): Formatter[] {
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const [name = "", ...args] = p.split(":").map((a) => a.trim());
      return { name: name.toLowerCase(), args };
    });
}

/** Compile template source into an AST. Throws {@link TemplateSyntaxError} on unbalanced blocks. */
export function compileTemplate(source: string): CompiledTemplate {
  const root: TemplateNode[] = [];
  const fields = new Set<string>();
  type Frame = { node: Extract<TemplateNode, { t: "each" | "if" }>; list: TemplateNode[]; kind: string };
  const stack: Frame[] = [];
  let list = root;
  let cursor = 0;

  const text = (to: number) => {
    if (to > cursor) list.push({ t: "text", v: source.slice(cursor, to) });
  };
  const note = (path: string) => {
    if (path && !path.startsWith("@") && path !== "this" && path !== ".") fields.add(path);
  };

  TAG.lastIndex = 0;
  for (let match = TAG.exec(source); match; match = TAG.exec(source)) {
    text(match.index);
    cursor = match.index + match[0].length;
    const body = (match[1] ?? "").trim();

    if (body.startsWith("#each ")) {
      const path = body.slice(6).trim();
      note(path);
      const node: TemplateNode = { t: "each", path, body: [] };
      list.push(node);
      stack.push({ node, list, kind: "each" });
      list = node.body;
    } else if (body.startsWith("#if ") || body.startsWith("#unless ")) {
      const negate = body.startsWith("#unless ");
      const cond = parseCondition(body.slice(negate ? 8 : 4));
      note(cond.path);
      const node: TemplateNode = { t: "if", cond, then: [], else: [], negate };
      list.push(node);
      stack.push({ node, list, kind: negate ? "unless" : "if" });
      list = node.then;
    } else if (body === "else") {
      const top = stack[stack.length - 1];
      if (!top || top.node.t !== "if") throw new TemplateSyntaxError("{{else}} outside {{#if}}");
      list = top.node.else;
    } else if (body.startsWith("/")) {
      const kind = body.slice(1).trim();
      const top = stack.pop();
      if (!top || top.kind !== kind) throw new TemplateSyntaxError(`Unexpected {{/${kind}}}`);
      list = top.list;
    } else if (body.startsWith("!")) {
      // comment
    } else {
      const [path = "", ...fmts] = body.split("|");
      note(path.trim());
      list.push({ t: "var", path: path.trim(), fmts: parseFormatters(fmts) });
    }
  }
  text(source.length);
  if (stack.length) throw new TemplateSyntaxError(`Unclosed {{#${stack[stack.length - 1]?.kind}}}`);
  return { nodes: root, fields: [...fields] };
}

// ---------------------------------------------------------------- formatters

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeText(value: string): string {
  const escaped = value.replace(/[&<>"']/g, (c) => ESC[c] ?? c);
  // An interpolated value can itself contain template expressions. Preserve the visible text
  // while keeping a downstream template compiler from treating data as another program.
  return escaped.includes("{{") ? escaped.replace(/[{}()]/g, c => "&#" + c.charCodeAt(0) + ";") : escaped;
}

function asNumber(v: unknown): number {
  if (typeof v === "number") return v;
  const n = Number(String(v).replace(/[^0-9.+\-eE]/g, ""));
  return Number.isFinite(n) ? n : Number.NaN;
}

/** A value that is inserted without HTML escaping. Only produced by trusted formatters. */
export class RawValue {
  constructor(readonly html: string) {}
}

/** JSON that is safe inside <script> and HTML text (no `<`, `>`, `&`, U+2028/9). */
export function safeJson(value: unknown): string {
  const text = JSON.stringify(value) ?? "null";
  return text.replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export const FORMATTERS: Record<string, (value: unknown, args: string[]) => unknown> = {
  number: (v, [d]) => {
    const n = asNumber(v);
    return Number.isNaN(n) ? v : n.toLocaleString("en-US", d ? { maximumFractionDigits: +d, minimumFractionDigits: +d } : undefined);
  },
  currency: (v, [code = "USD"]) => {
    const n = asNumber(v);
    try {
      return Number.isNaN(n) ? v : n.toLocaleString("en-US", { style: "currency", currency: code.toUpperCase() });
    } catch {
      return v;
    }
  },
  percent: (v, [d = "0"]) => {
    const n = asNumber(v);
    return Number.isNaN(n) ? v : `${(Math.abs(n) <= 1 ? n * 100 : n).toFixed(+d)}%`;
  },
  compact: (v) => {
    const n = asNumber(v);
    return Number.isNaN(n) ? v : n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
  },
  upper: (v) => String(v).toUpperCase(),
  lower: (v) => String(v).toLowerCase(),
  title: (v) => String(v).replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()),
  truncate: (v, [n = "80"]) => {
    const s = String(v);
    return s.length > +n ? `${s.slice(0, +n - 1)}…` : s;
  },
  date: (v) => {
    const d = new Date(String(v));
    return Number.isNaN(d.getTime())
      ? v
      : d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
  },
  json: (v) => JSON.stringify(v),
  /** `{{ icon | icon }}`: the value is an icon name (`rocket`, `lucide:arrow-right`); unknown names are predicted. */
  icon: (v, [size]) => new RawValue(renderIcon(String(v ?? ""), size ? { size: /^\d+$/.test(size) ? Number(size) : size } : {})),
  /** Unescaped, script-safe JSON for `const data = {{x | jsonraw}};` inside a template <script>. */
  jsonraw: (v) => new RawValue(safeJson(v)),
  /** `{{this | uikit}}`: a Netra UI JSON tree rendered by the component catalogue (see uikit/). */
  uikit: (v) => new RawValue(renderUi(v)),
  default: (v, [fallback = ""]) => (v === undefined || v === null || v === "" ? fallback : v),
  length: (v) => (Array.isArray(v) || typeof v === "string" ? v.length : 0),
  join: (v, [sep = ", "]) => (Array.isArray(v) ? v.join(sep) : v),
  pct: (v) => {
    const n = asNumber(v);
    return Number.isNaN(n) ? v : `${Math.max(0, Math.min(100, n))}%`;
  },
};

// ---------------------------------------------------------------- render

interface Scope {
  value: unknown;
  meta?: { index: number; length: number };
}

function getPath(value: unknown, path: string): unknown {
  let cur = value;
  for (const key of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    if (typeof cur !== "object") return undefined;
    // Own properties only: a template must never reach prototypes.
    if (!Object.hasOwn(cur as object, key)) return undefined;
    cur = (cur as Record<string, unknown>)[key];
  }
  return cur;
}

function lookup(scopes: Scope[], path: string): unknown {
  if (path === "this" || path === ".") return scopes[scopes.length - 1]?.value;
  if (path.startsWith("@")) {
    for (let i = scopes.length - 1; i >= 0; i--) {
      const meta = scopes[i]?.meta;
      if (!meta) continue;
      switch (path) {
        case "@index": return meta.index;
        case "@n": return meta.index + 1;
        case "@first": return meta.index === 0;
        case "@last": return meta.index === meta.length - 1;
        case "@delay": return `${(meta.index * 0.07).toFixed(2)}s`;
      }
    }
    return undefined;
  }
  const head = path.split(".")[0] ?? "";
  for (let i = scopes.length - 1; i >= 0; i--) {
    const v = scopes[i]?.value;
    if (v && typeof v === "object" && Object.hasOwn(v as object, head)) return getPath(v, path);
  }
  return undefined;
}

function truthy(v: unknown): boolean {
  return Array.isArray(v) ? v.length > 0 : Boolean(v);
}

function compare(left: unknown, cond: Condition): boolean {
  const { op, value } = cond;
  if (!op) return truthy(left);
  const l = typeof value === "number" ? asNumber(left) : left;
  switch (op) {
    case "==": return l === value || String(l) === String(value);
    case "!=": return !(l === value || String(l) === String(value));
    case ">": return Number(l) > Number(value);
    case "<": return Number(l) < Number(value);
    case ">=": return Number(l) >= Number(value);
    case "<=": return Number(l) <= Number(value);
  }
}

function display(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** Render a compiled template against JSON data. Never throws; output is escaped and capped. */
export function renderCompiled(
  compiled: CompiledTemplate,
  data: unknown,
  limits: Partial<RenderLimits> = {},
): string {
  const cap = { ...DEFAULT_RENDER_LIMITS, ...limits };
  let out = "";
  let iterations = 0;

  const walk = (nodes: TemplateNode[], scopes: Scope[], depth: number): void => {
    for (const node of nodes) {
      if (out.length > cap.maxOutput) return;
      switch (node.t) {
        case "text":
          out += node.v;
          break;
        case "var": {
          let value = lookup(scopes, node.path);
          for (const f of node.fmts) {
            const fn = FORMATTERS[f.name];
            if (fn) value = fn(value, f.args);
          }
          out += value instanceof RawValue ? value.html : escapeText(display(value));
          break;
        }
        case "if": {
          const result = compare(lookup(scopes, node.cond.path), node.cond) !== node.negate;
          walk(result ? node.then : node.else, scopes, depth);
          break;
        }
        case "each": {
          if (depth >= cap.maxDepth) break;
          const raw = lookup(scopes, node.path);
          const items = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];
          for (let i = 0; i < items.length; i++) {
            if (++iterations > cap.maxIterations) return;
            walk(node.body, [...scopes, { value: items[i], meta: { index: i, length: items.length } }], depth + 1);
          }
          break;
        }
      }
    }
  };

  walk(compiled.nodes, [{ value: data }], 0);
  return out.length > cap.maxOutput ? out.slice(0, cap.maxOutput) : out;
}

/** One-shot compile + render. Prefer {@link TemplateRegistry} when rendering repeatedly. */
export function renderTemplate(source: string, data: unknown, limits?: Partial<RenderLimits>): string {
  return renderCompiled(compileTemplate(source), data, limits);
}

// ---------------------------------------------------------------- registry

const ID = /^[a-z][a-z0-9-]{0,47}$/;
const MAX_SOURCE = 24_000;
const MAX_TEMPLATES = 48;

export interface TemplateInfo {
  id: string;
  fields: string[];
  bytes: number;
}

/**
 * Holds the components available to one conversation turn: host-provided ones
 * plus any the model defines. Compilation is cached per definition.
 */
export class TemplateRegistry {
  private readonly items = new Map<string, { source: string; compiled: CompiledTemplate }>();
  /** Icon sets that belong to this registry's request only (a tenant's plugins): visible while it renders, never registered globally. */
  private readonly iconSets?: Record<string, IconSet>;

  constructor(initial?: Record<string, string>, options: { iconSets?: Record<string, IconSet> } = {}) {
    if (initial) for (const [id, source] of Object.entries(initial)) this.tryDefine(id, source);
    if (options.iconSets && Object.keys(options.iconSets).length) this.iconSets = options.iconSets;
  }

  /** Define or replace a template. Throws on a bad id, oversize source or syntax error. */
  define(id: string, source: string): CompiledTemplate {
    if (!ID.test(id)) throw new TemplateSyntaxError(`Invalid template id "${id}"`);
    if (source.length > MAX_SOURCE) throw new TemplateSyntaxError("Template too large");
    if (!this.items.has(id) && this.items.size >= MAX_TEMPLATES) throw new TemplateSyntaxError("Too many templates");
    const compiled = compileTemplate(source);
    this.items.set(id, { source, compiled });
    return compiled;
  }

  /** Like {@link define} but returns false instead of throwing. */
  tryDefine(id: string, source: string): boolean {
    try {
      this.define(id, source);
      return true;
    } catch {
      return false;
    }
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  source(id: string): string | undefined {
    return this.items.get(id)?.source;
  }

  /** Render `id` with `data`. Returns null when the template does not exist. */
  render(id: string, data: unknown, limits?: Partial<RenderLimits>): string | null {
    const item = this.items.get(id);
    if (!item) return null;
    const prepared = prepareTemplateData(id, data);
    return prepared === null ? null : withIconSets(this.iconSets, () => renderCompiled(item.compiled, prepared, limits));
  }

  list(): TemplateInfo[] {
    return [...this.items].map(([id, { source, compiled }]) => ({ id, fields: compiled.fields, bytes: source.length }));
  }

  toJSON(): Record<string, string> {
    return Object.fromEntries([...this.items].map(([id, { source }]) => [id, source]));
  }
}

// ---------------------------------------------------------------- data helpers

/** Resolve `data`, `data.items`, `data.items.0` against host data. */
export function resolveDataRef(data: unknown, ref: string): unknown {
  const parts = ref.trim().split(".");
  if (parts[0] !== "data") return undefined;
  return parts.length === 1 ? data : getPath(data, parts.slice(1).join("."));
}

/**
 * Compact, deterministic description of a JSON value for the prompt: shape and
 * a couple of samples instead of the whole payload, so the model designs against
 * the schema and the engine (not the model) copies the data.
 */
export function describeData(data: unknown, maxChars = 1_800): string {
  const lines: string[] = [];
  const visit = (value: unknown, path: string, depth: number): void => {
    if (lines.join("\n").length > maxChars) return;
    if (Array.isArray(value)) {
      lines.push(`${path}: array(${value.length})`);
      if (value[0] !== undefined && depth < 4) visit(value[0], `${path}[0]`, depth + 1);
    } else if (value && typeof value === "object") {
      lines.push(`${path}: object {${Object.keys(value).slice(0, 14).join(", ")}}`);
      if (depth < 4) {
        for (const [k, v] of Object.entries(value).slice(0, 14)) {
          if (v && typeof v === "object") visit(v, `${path}.${k}`, depth + 1);
          else lines.push(`${path}.${k}: ${typeof v} e.g. ${JSON.stringify(v)?.slice(0, 40)}`);
        }
      }
    } else {
      lines.push(`${path}: ${typeof value} e.g. ${JSON.stringify(value)?.slice(0, 40)}`);
    }
  };
  visit(data, "data", 0);
  const text = lines.join("\n");
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n…` : text;
}
