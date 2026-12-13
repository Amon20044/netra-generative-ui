import { resolveUiType } from "../uikit/catalog.js";
import { resolveUiLayout, UI_LAYOUTS } from "../uikit/layouts.js";
import { fits, tupleToNode, UI_SIGNATURE_SET, type SignatureSet } from "../uikit/signature.js";
import { closeJsonStructure } from "./json.js";

/** Structural subset of createUiCatalog. No dependency on the React renderer or a host. */
export interface ParserCatalog {
  readonly signatureSet: SignatureSet;
  readonly aliases?: ReadonlyMap<string, string>;
  readonly defaults?: ReadonlyMap<string, Record<string, unknown>>;
}

type Obj = Record<string, unknown>;
const record = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const canonical = new Map([...UI_SIGNATURE_SET.keys(), ...UI_LAYOUTS.map(l => l.name)].map(name => [name.toLowerCase(), name]));
// Layout slot types are independent of human-readable prompt descriptions.
const listSlots = new Map([
  ["Dashboard", ["kpis", "charts", "insights"]],
  ["Report", ["highlights", "sections", "sources"]],
  ["Compare", ["items", "criteria"]],
  ["Detail", ["badges", "stats", "facts", "timeline"]],
  ["Guide", ["steps", "tips"]],
  ["Bento", ["cells"]],
]);

function resolve(raw: unknown, catalog?: ParserCatalog, aliases = false): string | undefined {
  if (typeof raw !== "string" || raw.length > 80) return;
  const key = raw.trim().toLowerCase();
  // "user" or "number" in ordinary data must not silently become Avatar or Stat.
  return catalog?.aliases?.get(key) ?? canonical.get(key) ?? (aliases ? resolveUiType(raw) ?? resolveUiLayout(raw) : undefined);
}

/** Guessing a wrapper never confers permission to execute code, ask follow-ups or contact a host. */
function safe(value: unknown, data = false): boolean {
  if (!value || typeof value !== "object") return typeof value !== "number" || Number.isFinite(value);
  const tuple = Array.isArray(value);
  const type = data ? undefined : tuple ? value[0] : (value as Obj).type ?? (value as Obj).component ?? (value as Obj).as ?? (value as Obj).element;
  const name = typeof type === "string" && type.length <= 80 ? resolveUiType(type) : undefined;
  if (name === "Html" || name === "Lab" || name === "Button" || name === "PromptInput" || name === "Suggestions") return false;
  if (tuple) return value.every(v => safe(v, data));
  for (const [k, v] of Object.entries(value)) {
    if (/^(?:__proto__|prototype|constructor|dangerouslySetInnerHTML|srcdoc|on[a-z]+|action[s]?|submit|ask|prompt|bindings?|script|js|html|css|style|href|formaction)$/i.test(k)) return false;
    if (/^(?:src|url)$/i.test(k) && (typeof v !== "string" || !/^https:\/\//i.test(v))) return false;
    if (!safe(v, data || (name === "Table" && (k === "rows" || k === "columns")))) return false;
  }
  return true;
}

type Classification = "ui" | "unknown" | "invalid" | "unsafe";
function classify(value: unknown, catalog: ParserCatalog | undefined, wrapped: boolean): Classification {
  const registry = catalog?.signatureSet ?? UI_SIGNATURE_SET;
  const nameFor = (raw: unknown) => resolve(raw, catalog, wrapped);
  const name = nameFor(Array.isArray(value) ? value[0] : record(value) ? value.type ?? value.component ?? value.layout : null);
  if (!name) return "unknown";
  if (!safe(value)) return "unsafe";
  function valid(input: unknown): boolean {
    const node = Array.isArray(input) ? tupleToNode(input, registry, nameFor) : input;
    if (!record(node)) return false;
    const type = nameFor(node.type ?? node.component ?? node.layout);
    if (!type || (node.props !== undefined && !record(node.props))) return false;
    const props: Obj = { ...catalog?.defaults?.get(type), ...(record(node.props) ? node.props : {}), ...node };
    const slots = listSlots.get(type);
    if (type === "TopSplit") {
      const regions = [props.top, props.left, props.right, props.bottom].filter(v => v != null);
      return regions.length > 0 && regions.every(v => typeof v === "string" || valid(v));
    }
    if (slots) {
      if (slots.some(k => props[k] != null && !Array.isArray(props[k]))) return false;
      const items = (k: string) => Array.isArray(props[k]) && props[k].length > 0;
      if (type === "Compare") return items("items");
      if (type === "Guide") return items("steps");
      if (type === "Bento") return items("cells") && (props.cells as unknown[]).every(c =>
        record(c) && (valid(c.child ?? (c.type && c.type !== "Bento" ? c : null)) || (Array.isArray(c.children) && c.children.length > 0 && c.children.every(valid))));
      if (type === "Detail") return typeof props.title === "string" && (slots.some(items) || typeof props.body === "string");
      return slots.some(items) || typeof props.summary === "string" ||
        (type === "Dashboard" && ((record(props.chart) && valid({type: "Chart", ...props.chart})) ||
          (record(props.table) && valid({type: "Table", ...props.table}))));
    }
    const sig = registry.get(type);
    if (!sig || !safeProps(sig.name, props)) return false;
    for (const arg of sig.args) {
      const v = props[arg.name];
      if (v === undefined && type === "Table" && arg.name === "columns") continue; // the renderer derives columns from rows
      if (v === undefined && type === "Stat" && arg.name === "label") continue;
      if (v == null) { if (arg.req) return false; continue; }
      if (!fits(v, arg.type) || (arg.enum && !arg.enum.includes(String(v)))) return false;
    }
    if (type === "Table" && !(Array.isArray(props.rows) && props.rows.length && props.rows.every(row => Array.isArray(row) || record(row)))) return false;
    if (type === "Chart" && ![props.series, props.values, props.data].some(v => Array.isArray(v) && v.length)) return false;
    const kids = props.children ?? (sig.children ? props.items ?? props.content : undefined);
    if (kids !== undefined) {
      const list = Array.isArray(kids) ? kids : [kids];
      if (!list.length || !list.every(k => typeof k === "string" || valid(k))) return false;
    } else if (sig.children && !(props.title || props.left || props.right)) return false;
    return true;
  }
  return valid(value) ? "ui" : "invalid";
}

// Named arguments can be synthesized by tuple expansion. Check the resulting action slots too.
function safeProps(type: string, props: Obj): boolean {
  return type !== "Html" && type !== "Lab" && type !== "Button" &&
    props.ask == null && props.action == null && props.submit == null && props.actions == null;
}

export interface Inference {
  kind: Classification | "malformed";
  body: string;
  title?: string;
  repaired?: boolean;
}

/** Only called at a structural boundary. A valid value takes one JSON.parse, regardless of token count. */
export function inferUi(raw: string, wrapped: boolean, maxDepth: number, catalog?: ParserCatalog): Inference {
  let value: unknown, repaired = false;
  try {
    value = JSON.parse(raw);
  } catch {
    try {
      const closed = closeJsonStructure(raw, maxDepth);
      if (!closed) return { kind: "malformed", body: raw };
      value = JSON.parse(closed);
      repaired = true;
    } catch {
      return { kind: "malformed", body: raw };
    }
  }
  try {
    const kind = classify(value, catalog, wrapped);
    const root = record(value) ? value : {};
    const chart = record(root.chart) ? root.chart : {};
    const title = [root.title, chart.title].find((v): v is string => typeof v === "string" && !!v.trim())?.trim().slice(0, 120);
    return { kind, title, repaired, body: repaired && kind === "ui" ? JSON.stringify(value) : raw };
  } catch {
    return { kind: "invalid", body: raw };
  }
}
