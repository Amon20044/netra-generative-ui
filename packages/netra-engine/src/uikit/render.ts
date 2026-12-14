import { fadeIllustration } from "../styles/edgeFade.js";
/**
 * The Netra UI renderer: a JSON component tree to themed HTML. Deterministic and server-side, so a UI streams in as soon as its JSON
 * closes, costs a fraction of the tokens of hand-written markup, and always follows the spacing, type and colour system. Interactive
 * parts (tabs, table sorting and search, forms, flowchart layout and editing, chart hover) are upgraded by the kit runtime; without
 * scripts everything still reads correctly (tabs stack, tables show every row, the flowchart is a list of cards).
 *
 * Everything a model wrote is escaped except the `Html` node, which is the deliberate custom-code escape hatch and goes through the
 * same sanitiser as any other visual.
 */
import { UI_COMPONENTS, resolveUiType } from "./catalog.js";
import { normalizeChart, renderChart } from "./charts.js";
import { topicIcon, uiMeaning } from "./meaning.js";
import { FRAME_CLIENT } from "./bindings.js";
import { renderIcon } from "../icons/registry.js";
import { expandUiLayout, resolveUiLayout } from "./layouts.js";
import { codeFamily, highlightCode } from "./highlight.js";
import { UI_SIGNATURE_SET, expandItems, tupleToNode, type SignatureSet } from "./signature.js";
import type { UiCatalog } from "./delta.js";
import { UIKIT_CSS } from "./css.js";
import { EXTRA_NEEDS, FIELD_KINDS, extraRenderers } from "./extra.js";
import { LAB_RUNTIME, labRenderer } from "./lab.js";
import { nxkCalc, nxkCalcPath, nxkFormat } from "./calc.js";

export interface UiNode { type: string; id?: string; children?: UiNode[]; [prop: string]: unknown }

export interface NormalizeUiOptions {
  preserveContainers?: boolean;
  /** Custom React components registered in the host catalogue, preserved as first-class nodes. */
  catalog?: UiCatalog;
  /** Shortcut: a list or set of custom component names (PascalCase) to preserve. */
  customTypes?: ReadonlySet<string> | readonly string[];
}

const LIMITS = { depth: 10, nodes: 400, text: 4000, rows: 500, cols: 16, items: 60 };

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const s = (v: unknown, max = 400) => (v === undefined || v === null ? "" : typeof v === "object" ? "" : String(v).slice(0, max));
const n = (v: unknown): number | undefined => { const x = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[,%\s]/g, "")) : NaN; return Number.isFinite(x) ? x : undefined; };
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const TONES: Record<string, string> = {
  primary: "primary", accent: "primary", brand: "primary", orange: "primary", highlight: "primary", active: "primary",
  info: "info", blue: "info", secondary2: "info", note: "info",
  good: "good", success: "good", green: "good", ok: "good", done: "good", positive: "good", pass: "good", complete: "good", completed: "good", active2: "good",
  warn: "warn", warning: "warn", amber: "warn", yellow: "warn", caution: "warn", pending: "warn", partial: "warn",
  bad: "bad", danger: "bad", error: "bad", red: "bad", negative: "bad", fail: "bad", failed: "bad", critical: "bad", destructive: "bad",
  muted: "muted", neutral: "muted", gray: "muted", grey: "muted", default: "", none: "",
};
const tone = (v: unknown): string => TONES[s(v, 20).toLowerCase()] ?? "";
// A tone is declared ("tone": "good" | "warn" | "bad" | "info" | "muted", or one of its listed aliases). Words in the content never pick a
// colour: "Overdue" or "Fallido" is shown as written, coloured only when the author gives it a tone.
const statusTone = (v: unknown): string => tone(s(v, 40).trim().replace(/\s+/g, ""));
const toneAttr = (v: unknown) => { const t = tone(v); return t ? ` data-tone="${t}"` : ""; };
const GAP: Record<string, number> = { none: 0, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, "2xl": 32 };
const gap = (v: unknown, d: number) => { if (typeof v === "number") return Math.max(0, Math.min(48, v <= 12 ? v * 4 : v)); return GAP[s(v, 4).toLowerCase()] ?? d; };
const icon = (name: unknown, size?: number) => { const ref = s(name, 60).trim(); return ref ? renderIcon(ref, size ? { size } : {}) : ""; };

/** Inline Markdown for short text: **bold**, *italic*, `code`, [label](https://url). Input is escaped first. */
function inline(text: unknown): string {
  return esc(s(text, LIMITS.text))
    .replace(/`([^`]{1,200})`/g, "<code>$1</code>")
    .replace(/:(good|warn|bad|info|primary|muted|green|yellow|amber|red|blue|success|warning|danger)\[([^\]\n]{1,160})\]/g, (_m, tn: string, body: string) => `<b class="nxk-tone"${toneAttr(tn)}>${body}</b>`)
    .replace(/\*\*([^*]{1,400})\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]{0,300})\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]{1,200})\]\((https?:\/\/[^\s)"]{1,500})\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
}

// ---------------------------------------------------------------- normalise

// A tuple's head must be a component name or alias exactly as written, so a list of words stays a list of words.
const EXACT = new Map([...UI_COMPONENTS.flatMap((c) => (c.aliases ?? []).map((al) => [al, c.name] as [string, string])).reverse(), ...UI_COMPONENTS.map((c) => [c.name, c.name] as [string, string])]);
const exactType = (name: string) => EXACT.get(name);

/** Any JSON a model wrote to a canonical, bounded tree. Returns null when there is nothing to show. */
export function normalizeUi(raw: unknown, options?: NormalizeUiOptions): UiNode | null {
  const customNames = new Set<string>(options?.catalog ? options.catalog.names : []);
  if (options?.customTypes) for (const t of options.customTypes) customNames.add(t);
  const customAlias = new Map<string, string>(options?.catalog ? options.catalog.aliases : []);
  for (const t of customNames) customAlias.set(t.toLowerCase(), t);
  const resolveCustom = (asked: unknown): string | undefined => {
    if (typeof asked !== "string" || !asked.trim()) return undefined;
    return customAlias.get(asked.trim().toLowerCase());
  };
  const sigSet: SignatureSet = options?.catalog ? options.catalog.signatureSet : UI_SIGNATURE_SET;
  const resolveExact = (name: string) => exactType(name) ?? (customNames.has(name) ? name : resolveCustom(name));

  let count = 0;
  const walk = (v: unknown, depth: number): UiNode | null => {
    if (count >= LIMITS.nodes || depth > LIMITS.depth || v === null || v === undefined) return null;
    if (typeof v === "string" || typeof v === "number") { count++; return { type: "Text", text: String(v) }; }
    if (Array.isArray(v)) {
      // A compact tuple: ["Stat", "Revenue", "$48k", 0.12] or ["WeatherCard", "Tokyo", 18] or ["Dashboard", {...slots}].
      const head = typeof v[0] === "string" && /^[A-Z][A-Za-z0-9]{1,36}$/.test(v[0]) ? v[0] : "";
      const t = head ? tupleToNode(v, sigSet, resolveExact) : null;
      if (t) return walk(t, depth);
      if (head && resolveCustom(head) && v[1] && typeof v[1] === "object" && !Array.isArray(v[1])) return walk({ ...(v[1] as object), type: resolveCustom(head) }, depth);
      if (head && resolveUiLayout(head) && v[1] && typeof v[1] === "object" && !Array.isArray(v[1])) return walk({ ...(v[1] as object), type: head }, depth);
      const kids = v.map((x) => walk(x, depth + 1)).filter((x): x is UiNode => !!x); return kids.length ? { type: "Stack", children: kids } : null; }
    if (typeof v !== "object") return null;
    let o = v as Record<string, unknown>;
    // A predefined layout (Dashboard, Report, Compare, Detail, Guide) becomes ordinary components; its empty slots never appear.
    const askedRaw = o.type ?? o.component;
    const laid = !resolveUiType(askedRaw) && !resolveCustom(askedRaw) || o.layout ? expandUiLayout(o) : null;
    if (laid) return walk(laid, depth);
    // { "Card": {...} } or { "WeatherCard": {...} } shorthand
    const keys = Object.keys(o);
    if (keys.length === 1 && (resolveUiType(keys[0]) || resolveCustom(keys[0])) && o[keys[0]!] && typeof o[keys[0]!] === "object" && !Array.isArray(o[keys[0]!])) o = { type: resolveCustom(keys[0]) ?? keys[0], ...(o[keys[0]!] as object) };
    const props = { ...obj(o.props), ...o };
    delete props.props;
    // Item lists written as tuples inside an object spec too: {"type":"Form","fields":[["rate","Rate",{"type":"slider",...}]]}.
    const canon = typeof props.type === "string" ? resolveUiType(props.type) : undefined;
    if (canon) Object.assign(props, expandItems({ ...props, type: canon }), { type: props.type });
    const asked = props.type ?? props.component ?? props.kind2 ?? props.element ?? props.as;
    const customType = resolveCustom(asked);
    let type = customType ?? resolveUiType(asked);
    // A node without a type: infer it from its shape.
    if (!type) {
      if (Array.isArray(props.columns) && Array.isArray(props.rows)) type = "Table";
      else if (Array.isArray(props.nodes) && (Array.isArray(props.edges) || Array.isArray(props.links))) type = "Flowchart";
      else if (Array.isArray(props.series) || (Array.isArray(props.values) && props.kind)) type = "Chart";
      else if (Array.isArray(props.tabs)) type = "Tabs";
      else if (props.html) type = "Html";
      else if (props.label !== undefined && props.value !== undefined) type = "Stat";
      else if (props.children || props.title) type = props.title ? "Card" : "Stack";
      else if (props.text) type = "Text";
      else return null;
    }
    // A typo'd heading level (`H3`) keeps its level.
    if (type === "Heading" && typeof asked === "string" && /^h[1-4]$/i.test(asked) && props.level === undefined) props.level = Number(asked[1]);
    if (type === "List" && typeof asked === "string" && /^(ol|ordered)/i.test(asked)) props.ordered = true;
    if (type === "Chart" && typeof asked === "string" && !props.kind) { const k = asked.toLowerCase().replace(/chart$/, ""); if (k && k !== "graph" && k !== "plot" && k !== "visualization") props.kind = k; }
    count++;
    const customDefaults = customType ? options?.catalog?.defaults.get(customType) : undefined;
    const node: UiNode = { ...(customDefaults ?? {}), type };
    for (const [k, val] of Object.entries(props)) {
      if (k === "type" || k === "component" || k === "children" || k === "element" || k === "as" || k === "__proto__" || k === "constructor" || k === "prototype") continue;
      node[k] = val;
    }
    if (type === "Flowchart") { node.dir = "down"; delete node.direction; }
    const rawKids = props.children
      ?? (type === "Split" ? [props.left, props.right].filter((x) => x !== undefined && x !== null && x !== "") : undefined)
      ?? (type === "Stack" || type === "Row" || type === "Grid" || type === "Card" || type === "Section" ? props.items ?? props.content : undefined);
    if (type === "Split") {
      delete node.left;
      delete node.right;
    }
    // children are injectable everywhere: a container's body, or the slot under any other component (a Button under Steps)
    if (rawKids !== undefined && (props.children !== undefined || !ITEM_TYPES.has(type))) {
      const kids = arr(rawKids).map((x) => walk(x, depth + 1)).filter((x): x is UiNode => !!x);
      if (kids.length) node.children = kids;
      if (node.items === rawKids) delete node.items;
      if (node.content === rawKids) delete node.content;
    }
    // Nested trees inside tabs and accordion items.
    if (type === "Tabs") node.tabs = arr(props.tabs ?? props.items).slice(0, 12).map((t) => { const to = obj(t); const kids = arr(to.children ?? to.content ?? to.body).map((x) => walk(x, depth + 2)).filter(Boolean); return { label: s(to.label ?? to.title ?? to.name, 40), icon: to.icon === false ? "none" : s(to.icon, 40), children: kids }; });
    if (type === "Accordion") node.items = arr(props.items ?? props.sections ?? props.faqs ?? props.questions).slice(0, LIMITS.items).map((t) => { const to = obj(t); const kids = arr(to.children ?? to.content2).map((x) => walk(x, depth + 2)).filter(Boolean); return { title: s(to.title ?? to.question ?? to.q ?? to.label, 200), text: s(to.text ?? to.answer ?? to.a ?? to.content ?? to.body, LIMITS.text), open: Boolean(to.open), children: kids }; });
    // Items host children too (a "Retry" button inside a failed step, a chart inside a list item), to any depth.
    const itemKey = ITEM_TYPES.has(type) && type !== "Accordion" ? (["items", "steps", "events", "rows"].find((k) => Array.isArray(node[k])) ?? "") : "";
    if (itemKey) node[itemKey] = arr(node[itemKey]).slice(0, LIMITS.items).map((it) => {
      if (!it || typeof it !== "object" || Array.isArray(it)) return it;
      const io = { ...(it as Record<string, unknown>) }, kidsIn = arr(io.children ?? io.content2);
      delete io.children;
      const ks = kidsIn.map((x) => walk(x, depth + 2)).filter((x): x is UiNode => !!x), acts = actionsOf(io.actions, depth + 2);
      delete io.actions;
      if (ks.length) io.children = ks;
      if (acts.length) io.actions = acts;
      return io;
    });
    // "actions": buttons that belong to this component, shown as one row at its end (strings are button labels that ask the chat)
    const acts = actionsOf(props.actions, depth + 1);
    if (acts.length) node.actions = acts; else delete node.actions;
    return node;
  };
  const actionsOf = (v: unknown, depth: number): UiNode[] => arr(v).slice(0, 6).map((a) => walk(typeof a === "string" ? { type: "Button", label: a } : a && typeof a === "object" && !Array.isArray(a) && !(a as { type?: unknown }).type ? { type: "Button", ...(a as object) } : a, depth)).filter((x): x is UiNode => !!x);
  return prune(walk(raw, 0), options?.preserveContainers);
}

// ---------------------------------------------------------------- empty pruning

const filled = (v: unknown): boolean => (typeof v === "string" ? v.trim() !== "" : typeof v === "number" ? Number.isFinite(v) : Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== false);
const anyOf = (o: UiNode, ...keys: string[]) => keys.some((k) => filled(o[k]));
const CONTAINERS = new Set(["Stack", "Row", "Grid", "Split", "Section"]);
/** Components whose content is a list of items (each item may host its own children). */
const ITEM_TYPES = new Set(["List", "Timeline", "Steps", "KeyValue", "Accordion"]);
/** Components that place their children themselves; every other component shows injected children in a slot below its content. */
const OWNS_CHILDREN = new Set(["Stack", "Row", "Grid", "Split", "Card", "Section", "Lab"]);
// Every built-in that takes children places them itself (Carousel slides, the body of a Dialog or Collapsible), so none gets the extra slot.
for (const [name, sig] of UI_SIGNATURE_SET) if (sig.children) OWNS_CHILDREN.add(name);
/** What each component needs before it is worth drawing. Missing it, the node is dropped instead of showing an empty frame. */
const NEEDS: Record<string, (o: UiNode) => boolean> = {
  Text: (o) => anyOf(o, "text", "content", "value", "label"),
  Heading: (o) => anyOf(o, "text", "title", "label"),
  Code: (o) => anyOf(o, "code", "text", "content"),
  Quote: (o) => anyOf(o, "text", "quote"),
  Kbd: (o) => anyOf(o, "keys", "text"),
  Badge: (o) => anyOf(o, "text", "label", "value"),
  Alert: (o) => anyOf(o, "text", "title", "description", "message"),
  Stat: (o) => anyOf(o, "value"),
  Progress: (o) => anyOf(o, "value"),
  Avatar: (o) => anyOf(o, "name", "title", "src", "image"),
  Icon: (o) => anyOf(o, "name", "icon", "text"),
  Image: (o) => /^(https:\/\/|data:image\/)/.test(s(o.src ?? o.url, 1000)),
  List: (o) => arr(o.items).some((it) => (typeof it === "object" && it ? anyOf(it as UiNode, "text", "title", "label") : filled(it))),
  KeyValue: (o) => arr(o.items ?? o.rows).length > 0,
  Timeline: (o) => arr(o.items ?? o.events).length > 0,
  Steps: (o) => arr(o.items ?? o.steps).length > 0,
  Table: (o) => arr(o.rows ?? o.data ?? o.body).length > 0,
  Chart: (o) => normalizeChart(o as Record<string, unknown>) !== null,
  Button: (o) => anyOf(o, "label", "text"),
  Accordion: (o) => arr(o.items).length > 0,
  Tabs: (o) => arr(o.tabs).length > 0,
  Form: (o) => arr(o.fields ?? o.inputs).length > 0,
  Flowchart: (o) => arr(o.nodes).length > 0,
  Html: (o) => anyOf(o, "html", "markup", "content"),
  Lab: (o) => anyOf(o, "code", "js", "script", "draw", "render", "frame", "setup", "html", "overlay"),
  Card: (o) => (o.children?.length ?? 0) > 0 || anyOf(o, "title", "text", "description", "footer", "value"),
  ...EXTRA_NEEDS,
  ...Object.fromEntries(Object.keys(FIELD_KINDS).map((k) => [k, (o: UiNode) => anyOf(o, "label", "name", "title")])),
};

function prune(n: UiNode | null, preserve = false): UiNode | null {
  if (!n) return null;
  if (Array.isArray(n.actions)) { const kept = (n.actions as UiNode[]).map(child => prune(child, preserve)).filter((x): x is UiNode => !!x); if (kept.length) n.actions = kept; else delete n.actions; }
  for (const k of ["items", "steps", "events", "rows"]) if (ITEM_TYPES.has(n.type) && Array.isArray(n[k])) n[k] = (n[k] as unknown[]).map((it) => {
    if (!it || typeof it !== "object" || Array.isArray(it)) return it;
    const io = it as Record<string, unknown>;
    if (Array.isArray(io.children)) { const kept = (io.children as UiNode[]).map(child => prune(child, preserve)).filter(Boolean); if (kept.length) io.children = kept; else delete io.children; }
    if (Array.isArray(io.actions)) { const kept = (io.actions as UiNode[]).map(child => prune(child, preserve)).filter(Boolean); if (kept.length) io.actions = kept; else delete io.actions; }
    return io;
  });
  if (n.children) { const kept = n.children.map(child => prune(child, preserve)).filter((x): x is UiNode => !!x); if (kept.length) n.children = kept; else delete n.children; }
  if (n.type === "Tabs") n.tabs = arr(n.tabs).map(obj).map((t): Record<string, unknown> => ({ ...t, children: arr(t.children).map((c) => prune(c as UiNode, preserve)).filter(Boolean) })).filter((t) => (t.children as unknown[]).length > 0 || filled(t.text));
  if (n.type === "Accordion") n.items = arr(n.items).map(obj).map((t): Record<string, unknown> => ({ ...t, children: arr(t.children).map((c) => prune(c as UiNode, preserve)).filter(Boolean) })).filter((t) => filled(t.title ?? t.question ?? t.label) && (filled(t.text ?? t.answer) || arr(t.children).length > 0));
  if (CONTAINERS.has(n.type)) {
    if (!n.children?.length) return null;
    // A lone child needs no wrapper, unless the container carries a title or an explicit delta-addressable id.
    if (!preserve && (n.type === "Stack" || n.type === "Row" || n.type === "Split") && n.children.length === 1 && !n.title && !n.id) return n.children[0]!;
  }
  const need = NEEDS[n.type];
  return need && !need(n) ? null : n;
}

// ---------------------------------------------------------------- render

let uid = 0, idBase = "";
const id = (p: string) => `${idBase}${p}${(++uid).toString(36)}`;

export interface RenderUiOptions {
  /**
   * `frame` (default): the HTML goes inside a Netra artifact frame, which already sandboxes everything.
   * `inline`: the HTML goes straight into your page, so custom code (Html nodes) is moved into its own sandboxed, self-sizing frame.
   */
  mode?: "frame" | "inline";
  /** Extra CSS variables for inline custom frames (from `themeVars(theme)`), so custom code matches your theme. */
  vars?: Record<string, string>;
  /** Prefix for generated ids. Give a stable one (React `useId()`) when the same HTML is rendered on server and client. */
  idPrefix?: string;
}
let inlineVars: Record<string, string> | null = null;

/** Render a UI tree (raw or normalised; predefined layouts included) to HTML. Never throws; empty parts are left out. */
export function renderUi(input: unknown, options: RenderUiOptions = {}): string {
  const root = normalizeUi(input);
  if (!root) return "";
  const outer = inlineVars, outerBase = idBase, outerUid = uid;
  inlineVars = options.mode === "inline" ? options.vars ?? {} : null;
  if (options.idPrefix !== undefined) { idBase = options.idPrefix.replace(/[^\w-]/g, ""); uid = 0; }
  try {
    return `<div class="nxk">${column([root])}</div>`;
  } finally {
    inlineVars = outer;
    if (options.idPrefix !== undefined) { idBase = outerBase; uid = outerUid; }
  }
}

function customScript(o: UiNode): string {
  return o.js ? `<script>${s(o.js, 16000).replace(/<\/script/gi, "<\\/script")}</script>` : "";
}

/** A sandboxed frame for custom code shown inline: scripts may run, but never with the page's origin, cookies or DOM. */
function customFrame(o: UiNode, runtime = ""): string {
  const vars = Object.entries(inlineVars ?? {}).filter(([k, v]) => /^--[\w-]{1,40}$|^color-scheme$/.test(k) && !/[;{}<>]/.test(v)).map(([k, v]) => `${k}:${v}`).join(";");
  const scheme = inlineVars?.["color-scheme"] === "dark" ? "dark" : inlineVars?.["color-scheme"] === "light" ? "light" : "light dark";
  const frameStyle = scheme === "dark" || scheme === "light" ? ` style="color-scheme:${scheme}"` : "";
  const size = `<script>(function(){function s(){try{parent.postMessage({type:"nxk-frame-size",h:Math.ceil(document.documentElement.getBoundingClientRect().height)},"*")}catch(e){}}addEventListener("load",s);try{new ResizeObserver(s).observe(document.documentElement)}catch(e){setInterval(s,500)}s()})()</script>`;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="${scheme}"><style>${UIKIT_CSS}</style><style>:root{color-scheme:${scheme};${vars}}html,body{margin:0;background:transparent}body{color:var(--nx-fg,CanvasText);font:14px/1.55 var(--nx-font,ui-sans-serif,system-ui,sans-serif)}</style>${o.css ? `<style>${s(o.css, 20000).replace(/<\/style/gi, "")}</style>` : ""}${runtime ? `<script>${runtime}</script>` : ""}${FRAME_CLIENT}</head><body>${s(o.html ?? o.markup ?? o.content, 60000)}${customScript(o)}${size}</body></html>`;
  return `<iframe class="nxk-frame"${frameStyle} sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer" loading="lazy" title="${esc(s(o.title, 80) || "Custom view")}" srcdoc="${esc(doc)}"></iframe>`;
}

function kids(o: UiNode): string { return (o.children ?? []).map(node).join(""); }

/** A control written on its own (a Slider, a Select) has no surface of its own. */
const isSoloControl = (c: UiNode): boolean =>
  c.type in FIELD_KINDS && !c.children?.length && !(Array.isArray(c.actions) && c.actions.length);

/**
 * Children laid out in a column. A run of single controls shares one quiet panel, so a calculator's inputs read as one layer beside
 * the cards they drive instead of floating on the page. Inside a surface that is already a box (a card, a form, a sheet) the panel is flat.
 */
function column(list: UiNode[]): string {
  let out = "";
  let run: UiNode[] = [];
  const flush = () => {
    if (run.length) out += `<div class="nxk-controls">${run.map(node).join("")}</div>`;
    run = [];
  };
  for (const c of list) {
    if (isSoloControl(c)) run.push(c);
    else {
      flush();
      out += node(c);
    }
  }
  flush();
  return out;
}

/** The children and action buttons an item (a step, a list entry, an event) hosts, in one consistent slot. */
function itemSlot(io: Record<string, unknown>): string {
  const ks = Array.isArray(io.children) ? (io.children as UiNode[]).map(node).join("") : "";
  const acts = Array.isArray(io.actions) ? actionRow(io.actions as UiNode[]) : "";
  return ks || acts ? `<div class="nxk-item-slot">${ks}${acts}</div>` : "";
}
const actionRow = (acts: UiNode[]): string => (acts.length ? `<div class="nxk-actions">${acts.map(node).join("")}</div>` : "");

function node(o: UiNode): string {
  try {
    const R = RENDER[o.type];
    if (!R) return kids(o) + actionRow((o.actions as UiNode[] | undefined) ?? []);
    const own = R(o);
    if (o.type === "Card") return own;
    // Injection: any component hosts children and actions. Containers place children themselves; everything else gets one slot below.
    const injected = (OWNS_CHILDREN.has(o.type) ? "" : kids(o)) + actionRow((o.actions as UiNode[] | undefined) ?? []);
    return injected ? `<div class="nxk-host" data-host="${esc(o.type)}">${own}<div class="nxk-slot">${injected}</div></div>` : own;
  } catch {
    return "";
  }
}

const head = (o: UiNode) => {
  const t = s(o.title, 160), d = s(o.description ?? o.subtitle, 600), ic = o.icon ? `<span class="nxk-ibox"${toneAttr(o.tone)}>${icon(o.icon)}</span>` : "";
  const b = o.badge ? `<span class="nxk-badge" data-variant="soft"${toneAttr(obj(o.badge).tone ?? o.tone)}>${esc(s(obj(o.badge).text ?? o.badge, 40))}</span>` : "";
  if (!t && !d && !ic) return "";
  return `<header class="nxk-card-head">${ic}<div class="nxk-grow">${t ? `<h3 class="nxk-card-title">${inline(t)}</h3>` : ""}${d ? `<p class="nxk-card-desc">${inline(d)}</p>` : ""}</div>${b}</header>`;
};

/** At most three per row by default. Four items are 2 + 2; other counts use 3 with the short last row stretched (see Grid). */
function balancedCols(count: number): number {
  if (count <= 3) return count;
  if (count === 4) return 2;
  return 3;
}

const SMALL = new Set(["Stat", "Progress", "Avatar", "Badge", "Icon", "Button", "Kbd"]);

const ALIGN: Record<string, string> = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch", baseline: "baseline", between: "space-between", around: "space-around" };

const RENDER: Record<string, (o: UiNode) => string> = {
  Stack: (o) => `<div class="nxk-stack" style="--g:${gap(o.gap, 12)}px${o.align ? `;align-items:${ALIGN[s(o.align, 10)] ?? "stretch"}` : ""}">${column(o.children ?? [])}</div>`,
  Row: (o) => `<div class="nxk-row" style="--g:${gap(o.gap, 8)}px;align-items:${ALIGN[s(o.align, 10)] ?? "center"};justify-content:${ALIGN[s(o.justify, 10)] ?? "flex-start"}${o.wrap === false ? ";flex-wrap:nowrap" : ""}">${kids(o)}</div>`,
  Grid: (o) => {
    const items = o.children ?? [], count = items.length || 1;
    const cols = Math.max(1, Math.min(6, Math.round(n(o.cols ?? o.columns) ?? balancedCols(count))));
    const explicitSpans = Boolean(o.bento) || items.some((c) => typeof c.span === "number" || typeof c.rowSpan === "number");
    // Balanced rows on a doubled track: 3 columns use 6 tracks (each item spans 2); a short last row stretches to fill the width.
    // When explicit bento spans are given, use direct 1-per-column tracks so span:2 / span:3 / rowSpan:2 land cleanly.
    const tracks = explicitSpans ? cols : cols === 3 ? 6 : cols === 2 ? 2 : cols;
    const cellStyle = (c: UiNode, k: number) => {
      if (explicitSpans) {
        const cs = Math.max(1, Math.min(cols, Math.round(n(c.span) ?? 1)));
        const rs = Math.max(1, Math.min(3, Math.round(n(c.rowSpan) ?? 1)));
        return `grid-column:span ${cs}${rs > 1 ? `;grid-row:span ${rs}` : ""}`;
      }
      const sp = cols === 3
        ? (() => { const r = count % 3; return (r === 1 && count > 3 && k >= count - 4) || (r === 2 && k >= count - 2) ? 3 : 2; })()
        : cols === 2
          ? (count % 2 === 1 && k === count - 1 ? 2 : 1)
          : 1;
      return `grid-column:span ${sp}`;
    };
    // Small items (numbers, bars, people, buttons) keep their columns on phones, just more compact; text cards stack.
    const keep = !explicitSpans && items.length > 0 && items.every((c) => SMALL.has(c.type));
    return `<div class="nxk-gridwrap"><div class="nxk-grid"${keep ? " data-keep" : ""} style="--tracks:${tracks};--g:${gap(o.gap, 12)}px">${items.map((c, k) => `<div class="nxk-cell" style="${cellStyle(c, k)}">${column([c])}</div>`).join("")}</div></div>`;
  },
  Split: (o) => {
    const items = o.children ?? [];
    if (items.length <= 1) return kids(o);
    const ratios: Record<string, string> = {
      "50/50": "minmax(0,1fr) minmax(0,1fr)",
      "60/40": "minmax(0,3fr) minmax(0,2fr)",
      "40/60": "minmax(0,2fr) minmax(0,3fr)",
      "70/30": "minmax(0,7fr) minmax(0,3fr)",
      "30/70": "minmax(0,3fr) minmax(0,7fr)",
      "65/35": "minmax(0,13fr) minmax(0,7fr)",
      "35/65": "minmax(0,7fr) minmax(0,13fr)",
    };
    const cols = ratios[s(o.ratio, 10)] ?? ratios["50/50"]!;
    return `<div class="nxk-gridwrap"><div class="nxk-split" style="--split:${cols};--g:${gap(o.gap, 14)}px">${items.slice(0, 2).map((c) => `<div class="nxk-cell">${column([c])}</div>`).join("")}</div></div>`;
  },
  Card: (o) => `<section class="nxk-card"${toneAttr(o.tone)}>${head(o)}${o.children?.length ? `<div class="nxk-card-body">${kids(sameTitleChart(o))}</div>` : o.text ? `<p class="nxk-text">${inline(o.text)}</p>` : ""}${Array.isArray(o.actions) && o.actions.length ? actionRow(o.actions as UiNode[]) : ""}${o.footer ? `<footer class="nxk-card-foot">${inline(s(o.footer, 300))}</footer>` : ""}</section>`,
  Section: (o) => `<section class="nxk-section">${o.eyebrow ? `<div class="nxk-eyebrow">${esc(s(o.eyebrow, 60))}</div>` : ""}${o.title ? `<h3 class="nxk-h2">${inline(o.title)}</h3>` : ""}${o.description ? `<p class="nxk-muted">${inline(o.description)}</p>` : ""}<div class="nxk-stack" style="--g:12px">${column(o.children ?? [])}</div></section>`,
  Separator: (o) => (o.label ? `<div class="nxk-sep-l" role="separator"><span>${esc(s(o.label, 60))}</span></div>` : `<hr class="nxk-sep">`),

  Heading: (o) => { const lv = Math.max(1, Math.min(4, n(o.level) ?? 2)); return `${o.eyebrow ? `<div class="nxk-eyebrow">${esc(s(o.eyebrow, 60))}</div>` : ""}<h${lv + 1} class="nxk-h${lv}">${inline(o.text ?? o.title ?? o.label)}</h${lv + 1}>`; },
  Text: (o) => `<p class="nxk-text"${o.tone === "muted" || o.muted ? ' data-tone="muted"' : ""}${o.size ? ` data-size="${esc(s(o.size, 3))}"` : ""}>${inline(o.text ?? o.content ?? o.value ?? o.label)}</p>`,
  Code: (o) => {
    const code = s(o.code ?? o.text ?? o.content, 20000).replace(/^\n+|\s+$/g, ""), lang = s(o.lang ?? o.language, 20);
    const fam = codeFamily(lang, code), shown = lang || (fam !== "plain" ? fam : "");
    return `<figure class="nxk-code" data-lang="${esc(fam)}"><figcaption><span class="nxk-code-title">${o.title ? esc(s(o.title, 80)) : `<span class="nxk-code-dots" aria-hidden="true"><i></i><i></i><i></i></span>`}</span><span class="nxk-code-tools">${shown ? `<span class="nxk-code-lang">${esc(shown)}</span>` : ""}<button type="button" class="nxk-code-copy" data-nxk-copy aria-label="Copy code">${icon("copy", 13)}<span>Copy</span></button></span></figcaption><pre><code>${highlightCode(code, lang)}</code></pre></figure>`;
  },
  Quote: (o) => `<blockquote class="nxk-quote"><p>${inline(o.text ?? o.quote)}</p>${o.cite || o.author ? `<cite>${esc(s(o.cite ?? o.author, 120))}</cite>` : ""}</blockquote>`,
  Kbd: (o) => `<span class="nxk-kbds">${arr(o.keys ?? o.text).slice(0, 6).map((k) => `<kbd class="nxk-kbd">${esc(s(k, 16))}</kbd>`).join("<span>+</span>")}</span>`,

  Badge: (o) => `<span class="nxk-badge" data-variant="${["outline", "solid"].includes(s(o.variant, 10)) ? s(o.variant, 10) : "soft"}"${(tone(o.tone ?? o.color) ? ` data-tone="${tone(o.tone ?? o.color)}"` : "")}>${o.icon ? icon(o.icon, 12) : ""}${esc(s(o.text ?? o.label ?? o.value, 60))}</span>`,
  Alert: (o) => { const t = tone(o.tone ?? o.kind2 ?? o.variant) || "info"; const ic = o.icon ?? ({ info: "info", good: "circle-check", warn: "triangle-alert", bad: "octagon-alert", primary: "sparkles", muted: "info" } as Record<string, string>)[t]; return `<div class="nxk-alert" role="note" data-tone="${t}"><span class="nxk-alert-ico">${icon(ic, 18)}</span><div class="nxk-grow">${o.title ? `<p class="nxk-alert-title">${inline(o.title)}</p>` : ""}<p class="nxk-alert-text">${inline(o.text ?? o.description ?? o.message)}</p></div></div>`; },
  Stat: (o) => {
    let delta = "";
    if (o.delta !== undefined && o.delta !== null && o.delta !== "") {
      const raw = o.delta, val = typeof raw === "number" ? raw : n(String(raw).replace(/^\+/, ""));
      // direction from the number itself (its sign, or a ↓ / ↑ written with it), or an explicit "direction"
      const up = o.direction === "down" ? false : o.direction === "up" ? true : typeof raw === "string" ? !/^\s*[-−↓]/.test(raw) : (val ?? 0) >= 0;
      const label = typeof raw === "number" ? `${raw >= 0 ? "+" : ""}${Math.abs(raw) <= 1.5 ? (raw * 100).toFixed(Math.abs(raw) < 0.1 ? 1 : 0) + "%" : raw.toLocaleString("en-US")}` : esc(s(raw, 20));
      const good = o.invert ? !up : up;
      delta = `<span class="nxk-delta" data-tone="${good ? "good" : "bad"}">${icon(up ? "trending-up" : "trending-down", 14)}${label}</span>`;
    }
    const trend = arr(o.trend ?? o.spark ?? o.sparkline).map(n).filter((x): x is number => x !== undefined).slice(-60);
    let spark = "";
    if (trend.length > 1) {
      const lo = Math.min(...trend), hi = Math.max(...trend), w = 120, h = 32;
      const pts = trend.map((v, i) => `${((i / (trend.length - 1)) * w).toFixed(1)},${(h - 2 - ((v - lo) / (hi - lo || 1)) * (h - 4)).toFixed(1)}`).join(" ");
      const sid = id("sp");
      spark = `<svg class="nxk-spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${sid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".22"/><stop offset=".6" stop-color="currentColor" stop-opacity=".07"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><polygon class="nxk-spark-fill" points="0,${h} ${pts} ${w},${h}" fill="url(#${sid})"/><polyline points="${pts}" pathLength="1"/></svg>`;
    }
    return `<div class="nxk-stat"${toneAttr(o.tone)}><div class="nxk-stat-top"><span class="nxk-stat-label">${esc(s(o.label ?? o.title, 80))}</span>${o.icon ? `<span class="nxk-ibox nxk-ibox-sm">${icon(o.icon, 15)}</span>` : ""}</div><div class="nxk-stat-main"><div class="nxk-stat-value">${esc(s(o.value, 40))}</div>${delta}</div>${o.hint ? `<div class="nxk-stat-foot"><span class="nxk-muted">${inline(o.hint)}</span></div>` : ""}${fadeIllustration(spark, o.edgeFade)}</div>`;
  },
  Progress: (o) => { const v = Math.max(0, Math.min(100, n(o.value) ?? 0)); return `<div class="nxk-progress"${toneAttr(o.tone)}>${o.label || o.showValue !== false ? `<div class="nxk-progress-top"><span>${inline(o.label ?? "")}</span><span class="nxk-muted">${Math.round(v)}%</span></div>` : ""}<div class="nxk-progress-track" role="progressbar" aria-valuenow="${v}" aria-valuemin="0" aria-valuemax="100"><i style="width:${v}%"></i></div>${o.hint ? `<span class="nxk-muted nxk-small">${inline(o.hint)}</span>` : ""}</div>`; },
  Avatar: (o) => { const name = s(o.name ?? o.title, 80), ini = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?"; const size = s(o.size, 2) || "md"; const src = s(o.src ?? o.image, 600); return `<div class="nxk-person"><span class="nxk-avatar" data-size="${esc(size)}">${/^https:\/\//.test(src) ? `<img src="${esc(src)}" alt="" loading="lazy">` : esc(ini)}</span>${name ? `<span><b>${esc(name)}</b>${o.hint || o.role ? `<small>${esc(s(o.hint ?? o.role, 120))}</small>` : ""}</span>` : ""}</div>`; },
  Icon: (o) => `<span class="nxk-icon"${toneAttr(o.tone)} style="font-size:${Math.max(12, Math.min(64, n(o.size) ?? 20))}px">${icon(o.name ?? o.icon ?? o.text)}</span>`,
  Image: (o) => { const src = s(o.src ?? o.url, 1000); if (!/^(https:\/\/|data:image\/)/.test(src)) return ""; return `<figure class="nxk-image">${fadeIllustration(`<img src="${esc(src)}" alt="${esc(s(o.alt ?? o.caption, 200))}" loading="lazy"${o.ratio ? ` style="aspect-ratio:${esc(s(o.ratio, 10))}"` : ""}>`, o.edgeFade)}${o.caption ? `<figcaption>${inline(o.caption)}</figcaption>` : ""}</figure>`; },
  List: (o) => {
    const ordered = Boolean(o.ordered), check = /check/i.test(s(o.icon ?? o.variant, 20)) || o.checklist;
    const items = arr(o.items).slice(0, LIMITS.items).map((it) => {
      const io = typeof it === "object" && it ? obj(it) : { text: it };
      const ic = io.icon ?? (check ? (io.done === false ? "circle" : "circle-check") : o.icon);
      return `<li>${ic ? `<span class="nxk-li-ico"${toneAttr(io.tone ?? (check && io.done !== false ? "good" : ""))}>${icon(ic, 16)}</span>` : ""}<span>${inline(io.text ?? io.title ?? io.label)}${io.hint ? `<small>${inline(io.hint)}</small>` : ""}${itemSlot(io)}</span></li>`;
    }).join("");
    return `<${ordered ? "ol" : "ul"} class="nxk-list"${o.icon || check ? ' data-icons="1"' : ""}>${items}</${ordered ? "ol" : "ul"}>`;
  },
  KeyValue: (o) => `<dl class="nxk-kv">${arr(o.items ?? o.rows).slice(0, LIMITS.items).map((it) => { const io = obj(it); return `<div><dt>${io.icon ? icon(io.icon, 14) : ""}${esc(s(io.key ?? io.label ?? io.name, 80))}</dt><dd>${inline(io.value)}${itemSlot(io)}</dd></div>`; }).join("")}</dl>`,
  Timeline: (o) => `<ol class="nxk-timeline">${arr(o.items ?? o.events).slice(0, LIMITS.items).map((it) => { const io = obj(it); return `<li${toneAttr(io.tone)}><span class="nxk-tl-dot"></span><div>${io.when || io.date ? `<div class="nxk-eyebrow">${esc(s(io.when ?? io.date, 40))}</div>` : ""}<div class="nxk-tl-title">${inline(io.title)}</div>${io.text ? `<p class="nxk-muted">${inline(io.text)}</p>` : ""}${itemSlot(io)}</div></li>`; }).join("")}</ol>`,
  Steps: (o) => `<ol class="nxk-steps">${arr(o.items ?? o.steps).slice(0, LIMITS.items).map((it, i) => { const io = typeof it === "object" ? obj(it) : { title: it }; const st = (({ done: "done", complete: "done", completed: "done", current: "current", active: "current", now: "current" } as Record<string, string>)[s(io.status, 12).trim().toLowerCase()]) ?? "todo"; return `<li data-status="${st}"><span class="nxk-step-n">${st === "done" ? icon("check", 14) : i + 1}</span><div><div class="nxk-step-title">${inline(io.title ?? io.text)}</div>${io.text && io.title ? `<p class="nxk-muted">${inline(io.text)}</p>` : ""}${itemSlot(io)}</div></li>`; }).join("")}</ol>`,
  Empty: (o) => `<div class="nxk-empty"><span class="nxk-ibox">${icon(o.icon ?? "inbox", 20)}</span><p class="nxk-alert-title">${inline(o.title ?? "Nothing here yet")}</p>${o.text ? `<p class="nxk-muted">${inline(o.text)}</p>` : ""}</div>`,

  Button: (o) => {
    const raw = ({ text: "tertiary", link: "tertiary", destructive: "danger" } as Record<string, string>)[s(o.variant, 12)] ?? s(o.variant, 12);
    const v = ["primary", "secondary", "outline", "ghost", "tertiary", "soft", "danger"].includes(raw) ? raw : "secondary";
    const inner = `${o.icon ? icon(o.icon, 15) : ""}<span>${esc(s(o.label ?? o.text, 60))}</span>`;
    const href = s(o.href ?? o.url, 1000);
    if (/^https?:\/\//.test(href)) return `<a class="nxk-btn" data-variant="${v}" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
    const ask = s(o.ask ?? o.prompt ?? o.label ?? o.text, 600);
    return `<button type="button" class="nxk-btn" data-variant="${v}" data-nx-action="ask" data-nx-text="${esc(ask)}">${inner}</button>`;
  },
  Accordion: (o) => { const name = o.multiple ? "" : id("acc"); return `<div class="nxk-acc">${arr(o.items).map((it) => { const io = obj(it); const body = Array.isArray(io.children) && io.children.length ? (io.children as UiNode[]).map(node).join("") : `<p class="nxk-text">${inline(io.text)}</p>`; return `<details class="nxk-acc-item"${name ? ` name="${name}"` : ""}${io.open ? " open" : ""}><summary><span>${inline(io.title)}</span>${icon("chevron-down", 16)}</summary><div class="nxk-acc-body">${body}</div></details>`; }).join("")}</div>`; },
  Tabs: (o) => {
    const tabs = arr(o.tabs).map(obj), base = id("tab");
    return `<div class="nxk-tabs" data-nxk-tabs><div class="nxk-tablist" role="tablist">${tabs.map((t, i) => `<button type="button" role="tab" id="${base}t${i}" aria-controls="${base}p${i}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${topicIcon(s(t.label,40),t.icon,14)}${esc(s(t.label, 40))}</button>`).join("")}</div>${tabs.map((t, i) => `<div class="nxk-tabpanel" role="tabpanel" id="${base}p${i}" aria-labelledby="${base}t${i}" data-label="${esc(s(t.label, 40))}"${i ? " data-hidden" : ""}>${(t.children as UiNode[] | undefined ?? []).map(node).join("")}</div>`).join("")}</div>`;
  },
  Form: (o) => renderForm(o),
  ...Object.fromEntries(Object.entries(FIELD_KINDS).map(([name, kind]) => [name, (o: UiNode) => soloField(o, kind)])),

  Table: (o) => renderTable(o),
  Chart: (o) => { const spec = normalizeChart(o as Record<string, unknown>); return spec ? renderChart(spec, id("g")) : ""; },
  Flowchart: (o) => renderFlowMarkup(o),
  Html: (o) => inlineVars ? customFrame(o) : `<div class="nxk-html">${o.css ? `<style>${s(o.css, 20000).replace(/<\/style/gi, "")}</style>` : ""}${s(o.html ?? o.markup ?? o.content, 60000)}${customScript(o)}</div>`,
};

Object.assign(RENDER, extraRenderers({ esc, s, n, arr, obj, inline, icon, node, kids, id, toneAttr, statusTone, highlight: highlightCode }));
const lab = labRenderer({ esc, s, n, arr, obj, inline, icon, node, kids, id, toneAttr, statusTone, highlight: highlightCode });
// Inline on a host page, the Lab's code runs in its own sandboxed, self-sizing frame, like any custom code.
RENDER.Lab = (o) => (inlineVars ? customFrame({ type: "Html", title: o.title, html: `<div class="nxk">${lab(o)}</div>` }, LAB_RUNTIME) : lab(o));

// ---------------------------------------------------------------- forms and live calculators

type Fmt = { format?: string; currency?: string; decimals?: number; prefix?: string; suffix?: string };
const fmtOf = (v: Record<string, unknown>): Fmt => ({ format: s(v.format, 12) || undefined, currency: s(v.currency, 3) || undefined, decimals: n(v.decimals), prefix: s(v.prefix ?? v.unitBefore, 6) || undefined, suffix: s(v.suffix ?? v.unit, 12) || undefined });
const fmtAttr = (f: Fmt) => esc(JSON.stringify(Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined))));
const fieldName = (fd: Record<string, unknown>, i: number) => s(fd.name ?? fd.id ?? fd.label ?? `f${i}`, 40).replace(/[^\w-]/g, "_");
const optionsOf = (fd: Record<string, unknown>) => arr(fd.options ?? fd.choices ?? fd.items).slice(0, 40).map((op) => { const oo = typeof op === "object" && op ? obj(op) : { label: op, value: op }; return { label: s(oo.label ?? oo.value ?? oo.text, 120), value: s(oo.value ?? oo.label ?? oo.text, 120), hint: s(oo.hint ?? oo.description, 160) }; });
const kindOf = (fd: Record<string, unknown>) => { const k = s(fd.kind ?? fd.input ?? fd.type2 ?? fd.control, 12).toLowerCase(); return k || (Array.isArray(fd.options ?? fd.choices) ? ((fd.options as unknown[] | undefined)?.every((x) => typeof x === "number") ? "slider" : "select") : fd.min !== undefined && fd.max !== undefined ? "slider" : "text"); };

const FIELD_FORMATS = new Set(["currency", "money", "percent", "percentage", "compact"]);
const CHOICE_KINDS = new Set(["select", "combobox", "radio", "choice"]);
/**
 * The field shapes models actually write, made whole: a value in the kind's place (["loan","Loan amount",400000]), a format there
 * (["loan","Loan amount","currency",400000]), a value in the options' place (["loan","Loan amount","number",400000]), `type` for
 * the kind, and `initial` or `defaultValue` for the value.
 */
function normField(raw: unknown): Record<string, unknown> {
  const fd: Record<string, unknown> = { ...obj(raw) };
  if (fd.kind === undefined && typeof fd.type === "string" && /^[a-z]/.test(fd.type)) fd.kind = fd.type;
  if (typeof fd.kind === "number") {
    fd.value ??= fd.kind;
    fd.kind = "number";
  } else if (typeof fd.kind === "string" && FIELD_FORMATS.has(fd.kind.toLowerCase())) {
    fd.format ??= fd.kind.toLowerCase().startsWith("percent") ? "percent" : fd.kind.toLowerCase() === "money" ? "currency" : fd.kind.toLowerCase();
    fd.kind = "number";
  }
  const op = fd.options;
  if (!CHOICE_KINDS.has(s(fd.kind, 12).toLowerCase()) && (typeof op === "number" || (typeof op === "string" && /^-?[\d.,]+$/.test(op.trim())))) {
    fd.value ??= op;
    delete fd.options;
  }
  fd.value ??= fd.default ?? fd.defaultValue ?? fd.initial ?? fd.initialValue;
  return fd;
}

/** Validation from `required: true`, `minLength`/`maxLength`, or a rules list like ["required", "minLength:2", "email"]. Returns HTML attributes. */
function ruleAttrs(fd: Record<string, unknown>): { attrs: string; type?: string } {
  const rules = (Array.isArray(fd.rules) ? fd.rules : typeof fd.rules === "string" ? fd.rules.split(/[,\s]+/) : []).map((r) => s(r, 40).trim()).filter(Boolean);
  const rule = (name: string) => rules.find((r) => r.toLowerCase().split(":")[0] === name.toLowerCase());
  const num = (name: string, direct: unknown) => n(direct) ?? n(rule(name)?.split(":")[1]);
  const minL = num("minLength", fd.minLength ?? fd.minlength), maxL = num("maxLength", fd.maxLength ?? fd.maxlength);
  let attrs = fd.required === true || rule("required") ? " required" : "";
  if (minL !== undefined && minL >= 0) attrs += ` minlength="${Math.round(minL)}"`;
  if (maxL !== undefined && maxL > 0) attrs += ` maxlength="${Math.round(maxL)}"`;
  const type = rule("email") ? "email" : rule("url") ? "url" : undefined;
  return { attrs, type };
}

/** A Chart that repeats its Card's title drops its own, so the card reads once: "Monthly Active Users" above the plot, not twice. */
function sameTitleChart(o: UiNode): UiNode {
  const t = s(o.title, 90).trim().toLowerCase();
  if (!t || !o.children?.some((c) => c.type === "Chart" && s(c.title, 90).trim().toLowerCase() === t)) return o;
  return { ...o, children: o.children.map((c) => (c.type === "Chart" && s(c.title, 90).trim().toLowerCase() === t ? { ...c, title: undefined } : c)) };
}

/**
 * One labelled control. Every kind shares the field shell (label above, one height, one radius), so mixed forms line up.
 * `computed` is true when a live formula on the form reads this field: a choice it reads starts on its first option, so
 * the result shown matches a visible choice. A choice no formula reads starts with nothing chosen,
 * so a quiz or a survey never shows an answer the person did not pick.
 */
function fieldHtml(fdIn: Record<string, unknown>, i: number, kindIn?: string, computed = false): string {
  let fd = fdIn;
  const nm = esc(fieldName(fd, i)), label = esc(s(fd.label ?? fd.title ?? fd.name, 80)), kind = kindIn ?? kindOf(fd), fid = id("f");
  const val = s(fd.value ?? fd.default, 200), hint = fd.hint || fd.description ? `<small class="nxk-field-hint">${inline(fd.hint ?? fd.description)}</small>` : "";
  const rules = ruleAttrs(fd), ph = s(fd.placeholder, 120);
  if (kind === "select" || kind === "combobox") { const ops = optionsOf(fd), picked = ops.some((op) => op.value === val || op.label === val); return `<label class="nxk-field" for="${fid}"><span>${label}</span><select id="${fid}" name="${nm}"${rules.attrs}>${ph && !picked ? `<option value="" disabled selected hidden>${esc(ph)}</option>` : ""}${ops.map((op) => `<option value="${esc(op.value)}"${op.value === val || op.label === val ? " selected" : ""}>${esc(op.label)}</option>`).join("")}</select>${hint}</label>`; }
  if (kind === "radio" || kind === "choice") { const ops = optionsOf(fd); return `<fieldset class="nxk-field nxk-radios"><legend>${label}</legend><div class="nxk-choices"${ops.length <= 4 && ops.every((op) => !op.hint) ? ' data-inline=""' : ""}>${ops.map((op, k) => `<label class="nxk-choice"><input type="radio" name="${nm}" value="${esc(op.value)}"${(val ? op.value === val || op.label === val : computed && k === 0) ? " checked" : ""}${k === 0 ? rules.attrs.replace(/ (minlength|maxlength)="\d+"/g, "") : ""}><span class="nxk-choice-text"><b>${esc(op.label)}</b>${op.hint ? `<small>${esc(op.hint)}</small>` : ""}</span></label>`).join("")}</div>${hint}</fieldset>`; }
  if (kind === "switch" || kind === "toggle") return `<label class="nxk-switch" for="${fid}"><span class="nxk-switch-text"><b>${label}</b>${fd.hint || fd.description ? `<small>${inline(fd.hint ?? fd.description)}</small>` : ""}</span><input id="${fid}" type="checkbox" role="switch" name="${nm}"${fd.value === true || /^(true|on|yes|1)$/i.test(val) ? " checked" : ""}><span class="nxk-switch-track" aria-hidden="true"></span></label>`;
  if (kind === "checkbox") return `<label class="nxk-check" for="${fid}"><input id="${fid}" type="checkbox" name="${nm}"${fd.value === true || /^(true|on|yes|1)$/i.test(val) ? " checked" : ""}><span>${label}</span></label>`;
  if (kind === "slider" || kind === "range") {
    // a numeric options list is the range: ["price","Home price","slider",[100000,1500000,10000],650000]
    const rg = Array.isArray(fd.options) && fd.options.length >= 2 && fd.options.every((x) => n(x) !== undefined) ? (fd.options as unknown[]).map((x) => n(x)!) : [];
    if (rg.length) fd = { ...fd, min: fd.min ?? rg[0], max: fd.max ?? rg[1], step: fd.step ?? rg[2] };
    const mn = n(fd.min) ?? 0, mx = n(fd.max) ?? 100, st = n(fd.step) ?? (mx - mn > 1000 ? Math.pow(10, Math.floor(Math.log10(mx - mn)) - 2) : mx - mn <= 2 ? 0.01 : 1), v = Math.min(mx, Math.max(mn, n(fd.value ?? fd.default) ?? mn)), f = fmtOf(fd);
    const pct = mx > mn ? ((v - mn) / (mx - mn)) * 100 : 0;
    return `<label class="nxk-field nxk-slider" for="${fid}"><span>${label} <output data-fmt="${fmtAttr(f)}">${esc(nxkFormat(v, f))}</output></span><input id="${fid}" type="range" name="${nm}" min="${mn}" max="${mx}" step="${st}" value="${v}" style="--p:${pct.toFixed(2)}%"><span class="nxk-slider-ends" aria-hidden="true"><small>${esc(nxkFormat(mn, f))}</small><small>${esc(nxkFormat(mx, f))}</small></span>${hint}</label>`;
  }
  if (kind === "otp" || kind === "code" || kind === "pin") {
    // One real input (paste, autofill, screen readers, works without scripts) under separate boxes the runtime fills in.
    const len = Math.max(4, Math.min(8, n(fd.length ?? fd.digits) ?? 6)), alnum = /^(alnum|alphanumeric|text|letters)$/i.test(s(fd.chars ?? fd.charset ?? fd.mode, 20));
    const v = (alnum ? val.replace(/[^a-z0-9]/gi, "").toUpperCase() : val.replace(/\D/g, "")).slice(0, len), half = len >= 6 && len % 2 === 0 ? len / 2 : 0;
    const slots = Array.from({ length: len }, (_, k) => `${half && k === half ? '<span class="nxk-otp-sep"></span>' : ""}<span class="nxk-otp-slot"${v[k] ? " data-filled" : ""}>${esc(v[k] ?? "")}</span>`).join("");
    return `<label class="nxk-field" for="${fid}"><span>${label}</span><span class="nxk-otp" data-nxk-otp style="--n:${len}"${alnum ? " data-alnum" : ""}>${slots}<input id="${fid}" class="nxk-otp-input" name="${nm}" inputmode="${alnum ? "text" : "numeric"}" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" maxlength="${len}"${alnum ? "" : ' pattern="[0-9]*"'} value="${esc(v)}" aria-label="${label}, ${len} ${alnum ? "characters" : "digits"}"></span>${hint}</label>`;
  }
  if (kind === "textarea") { const rows = Math.max(2, Math.min(12, Math.round(n(fd.rows) ?? 3))); return `<label class="nxk-field" for="${fid}"><span>${label}</span><textarea id="${fid}" name="${nm}" rows="${rows}" placeholder="${esc(ph)}"${rules.attrs}>${esc(val)}</textarea>${hint}</label>`; }
  const asked = s(fd.inputType ?? fd.kind ?? fd.type, 12).toLowerCase(), tk = /^(email|url|tel|password|number|date|time)$/.test(asked) ? asked : kind;
  const type = tk === "number" ? "number" : tk === "date" ? "date" : tk === "email" ? "email" : tk === "url" ? "url" : tk === "tel" || tk === "phone" ? "tel" : tk === "password" ? "password" : tk === "time" ? "time" : rules.type ?? "text";
  const pre = fd.prefix || fd.icon ? `<span class="nxk-input-pre">${fd.icon ? icon(fd.icon, 15) : esc(s(fd.prefix, 6))}</span>` : "", post = fd.suffix || fd.unit ? `<span class="nxk-input-post">${esc(s(fd.suffix ?? fd.unit, 12))}</span>` : "";
  const input = `<input id="${fid}" type="${type}" name="${nm}" value="${esc(val)}" placeholder="${esc(ph)}"${rules.attrs}${n(fd.min) !== undefined ? ` min="${n(fd.min)}"` : ""}${n(fd.max) !== undefined ? ` max="${n(fd.max)}"` : ""}${n(fd.step) !== undefined ? ` step="${n(fd.step)}"` : ""}>`;
  return `<label class="nxk-field" for="${fid}"><span>${label}</span>${pre || post ? `<span class="nxk-input-group">${pre}${input}${post}</span>` : input}${hint}</label>`;
}

/** The values a formula sees: every named field as a number (a checked box is 1), then each result by its name. */
function formVars(fields: Record<string, unknown>[]): Record<string, number> {
  const v: Record<string, number> = {};
  fields.forEach((fd, i) => {
    const kind = kindOf(fd), raw = fd.value ?? fd.default;
    let x = kind === "checkbox" || kind === "switch" || kind === "toggle" ? (raw === true || /^(true|on|yes|1)$/i.test(s(raw, 8)) ? 1 : 0) : n(raw) ?? (kind === "slider" || kind === "range" ? n(fd.min ?? arr(fd.options)[0]) ?? 0 : undefined);
    if (x === undefined && (kind === "radio" || kind === "select")) { const ops = optionsOf(fd); x = n(raw ?? ops[0]?.value) ?? 0; }
    v[fieldName(fd, i)] = x ?? 0;
  });
  return v;
}
const evalSafe = (expr: string, vars: Record<string, number>) => { try { return nxkCalc(expr, vars); } catch { return NaN; } };

function renderForm(o: UiNode): string {
  const fields = arr(o.fields ?? o.inputs).slice(0, 12).map(normField);
  const submit = obj(o.submit), results = arr(o.results ?? o.outputs ?? o.compute).slice(0, 6).map(obj).filter((r) => s(r.expr ?? r.formula, 400));
  const chart = obj(o.chart), chartExpr = s(chart.expr ?? chart.formula, 400);
  const ask = s(submit.ask ?? submit.prompt ?? o.ask, 800);
  const vars = formVars(fields);
  const outs = results.map((r, k) => {
    const f = fmtOf(r), expr = s(r.expr ?? r.formula, 400), name = s(r.name, 40).replace(/[^\w]/g, "");
    const v = evalSafe(expr, vars);
    if (name) vars[name] = v;
    return `<div class="nxk-result"${k === 0 ? ' data-hero=""' : ""}${toneAttr(r.tone)}><span class="nxk-result-label">${esc(s(r.label ?? r.name ?? "Result", 60))}</span><output data-expr="${esc(expr)}"${name ? ` data-name="${esc(name)}"` : ""} data-fmt="${fmtAttr(f)}">${esc(nxkFormat(v, f))}</output>${r.hint ? `<small>${inline(r.hint)}</small>` : ""}</div>`;
  }).join("");
  let plot = "";
  if (chartExpr) {
    const x = s(chart.x ?? chart.var, 20).replace(/[^\w]/g, "") || "x", from = s(chart.from ?? 0, 120), to = s(chart.to ?? 10, 120), W = 320, H = 120, N = 48;
    const a = evalSafe(from, vars), b = evalSafe(to, vars), ys: number[] = [];
    for (let k = 0; k < N; k++) ys.push(isFinite(a) && isFinite(b) ? evalSafe(chartExpr, { ...vars, [x]: a + ((b - a) * k) / (N - 1) }) : NaN);
    const p = nxkCalcPath(ys, W, H), f = fmtOf(chart), gid = id("cg");
    plot = `<figure class="nxk-calc-chart" data-nxk-calc-chart data-expr="${esc(chartExpr)}" data-x="${esc(x)}" data-from="${esc(from)}" data-to="${esc(to)}" data-fmt="${fmtAttr(f)}"><figcaption><span>${esc(s(chart.label ?? chart.title, 60))}</span><b data-end>${esc(nxkFormat(ys[N - 1] ?? NaN, f))}</b></figcaption><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--k-primary)" stop-opacity=".28"/><stop offset="1" stop-color="var(--k-primary)" stop-opacity="0"/></linearGradient></defs><path class="nxk-calc-area" d="${p.area}" fill="url(#${gid})"/><path class="nxk-calc-line" d="${p.line}" vector-effect="non-scaling-stroke"/></svg><div class="nxk-calc-axis"><small data-a>${esc(s(chart.fromLabel, 30) || nxkFormat(a, {}))}</small><small data-b>${esc(s(chart.toLabel, 30) || nxkFormat(b, {}))}</small></div></figure>`;
  }
  const live = outs || plot;
  // Extra buttons beside submit (Cancel, Save draft): each sends its own ask and never submits the form.
  // An extra button that repeats the submit button exactly (same label, no ask of its own) would be a second submit, so it is not drawn.
  const hasSubmit = !!(ask || !live), subLabel = s(submit.label ?? (live ? "Ask about this" : "Continue"), 40).trim().toLowerCase();
  const extra = arr(o.buttons ?? o.actions).slice(0, 4).map((b) => (typeof b === "string" ? { label: b } : obj(b))).filter((b) => s(b.label ?? b.text, 40)).filter((b) => { const l = s(b.label ?? b.text, 40).trim().toLowerCase(); return !(hasSubmit && !b.ask && !b.prompt && l === subLabel); }).map((b) => {
    const v = s(b.variant, 12), variant = ["primary", "secondary", "outline", "ghost", "tertiary", "soft", "danger"].includes(v) ? v : "secondary";
    return `<button type="button" class="nxk-btn" data-variant="${variant}" data-nx-action="ask" data-nx-text="${esc(s(b.ask ?? b.prompt ?? b.label ?? b.text, 600))}"><span>${esc(s(b.label ?? b.text, 40))}</span></button>`;
  }).join("");
  const btn = ask || !live || extra ? `<div class="nxk-row" style="--g:8px">${ask || !live ? `<button type="submit" class="nxk-btn" data-variant="${live ? "secondary" : "primary"}">${esc(s(submit.label ?? (live ? "Ask about this" : "Continue"), 40))}</button>` : ""}${extra}</div>` : "";
  // the field names the form's formulas read (results and the chart), as whole words (names hold only letters, digits, _ and -)
  const exprs = [...results.map((r) => s(r.expr ?? r.formula, 400)), chartExpr, s(chart.from, 120), s(chart.to, 120)].join(" ");
  const reads = (fd: Record<string, unknown>, i: number) => new RegExp(`(^|[^\\w])${fieldName(fd, i)}($|[^\\w])`).test(exprs);
  const controls = `${o.title ? `<p class="nxk-alert-title">${inline(o.title)}</p>` : ""}${o.description ? `<p class="nxk-muted">${inline(o.description)}</p>` : ""}${fields.map((fd, i) => fieldHtml(fd, i, undefined, reads(fd, i))).join("")}`;
  if (!live) return `<form class="nxk-form" data-nxk-form data-ask="${esc(ask)}">${controls}${btn}</form>`;
  return `<form class="nxk-form nxk-calc" data-nxk-form data-ask="${esc(ask)}"><div class="nxk-calc-in">${controls}${btn}</div><div class="nxk-calc-out">${outs ? `<div class="nxk-results">${outs}</div>` : ""}${plot}</div></form>`;
}

/** A single control written on its own (["Slider","Budget",0,5000,1200]): a field that asks the chat when it has an ask. */
function soloField(o: UiNode, kind: string): string {
  const ask = s(o.ask ?? obj(o.submit).ask, 800), field = fieldHtml(normField(o), 0, kind);
  return ask ? `<form class="nxk-form nxk-form-solo" data-nxk-form data-ask="${esc(ask)}">${field}<div class="nxk-row" style="--g:8px"><button type="submit" class="nxk-btn" data-variant="secondary">${esc(s(o.button ?? obj(o.submit).label ?? "Send", 30))}</button></div></form>` : `<div class="nxk-form nxk-form-solo" data-nxk-form>${field}</div>`;
}

// ---------------------------------------------------------------- table

type Col = { key: string; label: string; align: "left" | "right" | "center"; format: string; signed?: boolean; invert?: boolean; tones?: Record<string, string> };

function renderTable(o: UiNode): string {
  const rawCols = arr(o.columns ?? o.headers ?? o.head).slice(0, LIMITS.cols);
  let cols: Col[] = rawCols.map((c, i) => {
    const co = typeof c === "object" ? obj(c) : { label: c };
    const label = s(co.label ?? co.title ?? co.header ?? co.name ?? co.key, 80);
    const tones = co.tones && typeof co.tones === "object" ? Object.fromEntries(Object.entries(obj(co.tones)).slice(0, 24).map(([k, v]) => [k.trim().toLowerCase(), tone(v)]).filter(([, t]) => t)) : undefined;
    return { key: s(co.key ?? co.accessor ?? co.field ?? label, 80) || `c${i}`, label, align: (["left", "right", "center"].includes(s(co.align, 8)) ? s(co.align, 8) : "") as Col["align"], format: s(co.format ?? co.kind2 ?? co.type2, 12).toLowerCase(), invert: Boolean(co.invert), ...(co.signed === true ? { signed: true } : {}), ...(tones ? { tones } : {}) };
  });
  const rawRows = arr(o.rows ?? o.data ?? o.body).slice(0, LIMITS.rows);
  if (!cols.length && rawRows.length && typeof rawRows[0] === "object" && !Array.isArray(rawRows[0])) cols = Object.keys(obj(rawRows[0])).slice(0, LIMITS.cols).map((k) => ({ key: k, label: k.charAt(0).toUpperCase() + k.slice(1), align: "" as Col["align"], format: "" }));
  // A model may only supply positional rows. Keep their order without inventing semantic labels.
  if (!cols.length && Array.isArray(rawRows[0])) {
    const count = Math.min(LIMITS.cols, Math.max(...rawRows.map(r => Array.isArray(r) ? r.length : 0)));
    cols = Array.from({ length: count }, (_, i) => ({ key: "c" + i, label: "Column " + (i + 1), align: "" as Col["align"], format: "" }));
  }
  if (!cols.length) return "";
  const rows = rawRows.map((r) => (Array.isArray(r) ? cols.map((_, i) => r[i]) : cols.map((c) => { const ro = obj(r); return ro[c.key] ?? ro[c.label]; })));
  // A column's type comes from its values (all numbers: right-aligned, numeric sort), never from what its header says. Badges ("format":
  // "badge", with "tones": {value: tone}) and sign colouring ("signed": true) are declared on the column.
  cols.forEach((c, i) => {
    const vals = rows.map((r) => r[i]).filter((v) => v !== undefined && v !== null && v !== "");
    const numeric = vals.length > 0 && vals.every((v) => typeof v === "number" || /^[\s$€£₹+-]*[\d,.]+\s*(%|[kKmMbB])?$/.test(String(v)));
    if (!c.format && numeric) c.format = vals.some((v) => /%$/.test(String(v))) ? "text-num" : "number";
    if (!c.align) c.align = numeric || ["number", "currency", "percent"].includes(c.format) ? "right" : "left";
  });
  const currency = s(o.currency, 3).toUpperCase() || "USD";
  const cell = (v: unknown, c: Col): { html: string; sort: string } => {
    if (v === undefined || v === null || v === "") return { html: '<span class="nxk-muted">-</span>', sort: "" };
    if (typeof v === "object" && !Array.isArray(v)) { const vo = obj(v); return { html: `<span class="nxk-badge" data-variant="soft"${toneAttr(vo.tone)}>${esc(s(vo.text ?? vo.value ?? vo.label, 60))}</span>`, sort: s(vo.value ?? vo.text, 60) }; }
    const num = n(typeof v === "string" ? v.replace(/[$€£₹]/g, "") : v);
    if (c.format === "currency" && num !== undefined) return { html: esc(num.toLocaleString("en-US", { style: "currency", currency, maximumFractionDigits: Math.abs(num) < 100 ? 2 : 0 })), sort: String(num) };
    if (c.format === "percent" && num !== undefined) { const p = Math.abs(num) <= 1.5 && !String(v).includes("%") ? num * 100 : num; return { html: `${p.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`, sort: String(p) }; }
    if (c.format === "number" && typeof v === "number") return { html: esc(v.toLocaleString("en-US", { maximumFractionDigits: 2 })), sort: String(v) };
    if (c.format === "date") { const d = new Date(String(v)); if (!Number.isNaN(d.getTime())) return { html: esc(d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" })), sort: String(d.getTime()) }; }
    if (c.format === "badge") { const t = c.tones?.[s(v, 60).trim().toLowerCase()]; return { html: `<span class="nxk-badge" data-variant="soft"${t ? ` data-tone="${t}"` : ""}>${esc(s(v, 60))}</span>`, sort: s(v, 60) }; }
    if (typeof v === "boolean") return { html: v ? `<span class="nxk-bool" data-tone="good">${icon("check", 14)}</span>` : `<span class="nxk-bool" data-tone="muted">${icon("minus", 14)}</span>`, sort: v ? "1" : "0" };
    return { html: inline(v), sort: num !== undefined && c.align === "right" ? String(num) : s(v, 200).toLowerCase() };
  };
  const signed = (x: { html: string; sort: string }, v: unknown, c: Col) => {
    if (!c.signed) return x;
    const num = n(String(v ?? "").replace(/[^\d.+-]/g, ""));
    if (num === undefined || num === 0) return x;
    const good = c.invert ? num < 0 : num > 0;
    return { html: `<span class="nxk-delta" data-tone="${good ? "good" : "bad"}">${num > 0 && !/^\s*\+/.test(String(v)) ? "+" : ""}${x.html}</span>`, sort: x.sort };
  };
  const pageSize = Math.max(5, Math.min(100, n(o.pageSize) ?? 10));
  const searchable = o.search ?? o.searchable ?? rows.length > 8;
  const sortable = o.sortable !== false;
  const thead = `<thead><tr>${cols.map((c, i) => `<th scope="col" style="text-align:${c.align}"${sortable && c.label.trim() ? ` data-col="${i}" aria-sort="none"` : ""}>${sortable && c.label.trim() ? `<button type="button">${esc(c.label)}${icon("chevrons-up-down", 12)}</button>` : esc(c.label)}</th>`).join("")}</tr></thead>`;
  const tbody = `<tbody>${rows.map((r, ri) => `<tr${ri >= pageSize ? " data-page-hidden" : ""}>${cols.map((c, i) => { const x = signed(cell(r[i], c), r[i], c); return `<td style="text-align:${c.align}"${c.align === "right" ? ' class="nxk-num"' : ""} data-v="${esc(x.sort)}">${x.html}</td>`; }).join("")}</tr>`).join("")}</tbody>`;
  const tools = searchable ? `<div class="nxk-table-tools"><label class="nxk-search">${icon("search", 14)}<input type="search" placeholder="Search ${rows.length} rows" aria-label="Search the table"></label></div>` : "";
  // The row count only earns a footer when it can change (search) or needs a pager; a short table ends on its last row.
  const foot = !searchable && rows.length <= pageSize ? "" : `<div class="nxk-table-foot"><span class="nxk-muted" data-count>${rows.length} row${rows.length === 1 ? "" : "s"}</span>${rows.length > pageSize ? `<span class="nxk-pager"><button type="button" class="nxk-btn" data-variant="ghost" data-page="-1" aria-label="Previous page">${icon("chevron-left", 15)}</button><span data-pageinfo>1 / ${Math.ceil(rows.length / pageSize)}</span><button type="button" class="nxk-btn" data-variant="ghost" data-page="1" aria-label="Next page">${icon("chevron-right", 15)}</button></span>` : ""}</div>`;
  return `<div class="nxk-table" data-nxk-table data-page-size="${pageSize}">${o.title ? `<div class="nxk-table-title">${inline(o.title)}</div>` : ""}${tools}<div class="nxk-table-scroll"><table>${o.caption ? `<caption>${inline(o.caption)}</caption>` : ""}${thead}${tbody}</table></div>${foot}</div>`;
}

// ---------------------------------------------------------------- flowchart

export interface FlowEdge { from: string; to: string; label?: string; style?: "solid" | "dashed"; kind?: "arrow" | "line" | "both"; side?: "left" | "right" }

/** Edges as models write them: objects, `"a>b"`, `"a~>b:label"`, `"a<>b"`, `"a--b"`, or `[a, b, label]`. */
export function parseFlowEdges(raw: unknown, ids: Set<string>): FlowEdge[] {
  const out: FlowEdge[] = [];
  for (const e of arr(raw).slice(0, 120)) {
    let edge: FlowEdge | null = null;
    if (typeof e === "string") {
      for (const part of e.split(/[,;\n]+/)) {
        const m = /^\s*([\w.-]+)\s*(<>|~>|-->|->|>|--|=>)\s*([\w.-]+)\s*(?::\s*(.+))?$/.exec(part);
        if (m) out.push({ from: m[1]!, to: m[3]!, ...(m[4] ? { label: m[4].trim().slice(0, 60) } : {}), ...(m[2] === "~>" || m[2] === "-->" ? { style: "dashed" as const } : {}), ...(m[2] === "--" ? { kind: "line" as const } : m[2] === "<>" ? { kind: "both" as const } : {}) });
      }
      continue;
    }
    if (Array.isArray(e)) edge = { from: s(e[0], 60), to: s(e[1], 60), ...(e[2] ? { label: s(e[2], 60) } : {}) };
    else { const eo = obj(e); edge = { from: s(eo.from ?? eo.source ?? eo.a, 60), to: s(eo.to ?? eo.target ?? eo.b, 60), ...(eo.label ? { label: s(eo.label, 60) } : {}), ...(/dash|dot|async|feedback|loop/i.test(s(eo.style ?? eo.kind ?? eo.type2, 20)) || eo.dashed ? { style: "dashed" as const } : {}), ...(eo.side === "left" || eo.side === "right" ? { side: eo.side } : {}), ...(eo.arrow === false ? { kind: "line" as const } : eo.both || eo.bidirectional ? { kind: "both" as const } : {}) }; }
    if (edge) out.push(edge);
  }
  return out.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
}

function renderFlowMarkup(o: UiNode): string {
  const rawNodes = arr(o.nodes ?? o.items).slice(0, 48);
  const seen = new Set<string>();
  const nodes = rawNodes.map((r, i) => {
    const ro = typeof r === "string" ? { id: r, title: r } : obj(r);
    let nid = s(ro.id ?? ro.key ?? ro.title ?? ro.label, 60).trim().replace(/\s+/g, "_") || `n${i}`;
    while (seen.has(nid)) nid += "_";
    seen.add(nid);
    return { id: nid, title: s(ro.title ?? ro.label ?? ro.name ?? ro.id, 80), text: s(ro.text ?? ro.description ?? ro.subtitle ?? ro.desc, 240), eyebrow: s(ro.eyebrow ?? ro.kicker ?? ro.level, 40), icon: topicIcon(s(ro.title ?? ro.label ?? ro.name ?? ro.id, 80), ro.icon, 16, true), tone: tone(ro.tone ?? ro.color ?? ro.variant ?? uiMeaning(s(ro.title ?? ro.label ?? ro.name,80)).tone), chips: arr(ro.chips ?? ro.items ?? ro.workers ?? ro.tags).slice(0, 10).map((c) => s(typeof c === "object" ? obj(c).label ?? obj(c).text : c, 40)).filter(Boolean), size: ["wide", "full"].includes(s(ro.size ?? ro.width, 6)) ? s(ro.size ?? ro.width, 6) : "", rank: n(ro.rank ?? ro.layer ?? ro.row), shape: ["pill", "diamond", "circle", "note"].includes(s(ro.shape, 8)) ? s(ro.shape, 8) : "" };
  });
  if (!nodes.length) return "";
  const ids = new Set(nodes.map((x) => x.id));
  const edges = parseFlowEdges(o.edges ?? o.links ?? o.connections, ids);
  // A box whose title names nothing recognisable still gets a real icon from where it sits: start, branch, end or a step.
  for (const [k, x] of nodes.entries()) {
    if (!/<text /.test(x.icon)) continue;
    const ins = edges.filter((e) => e.to === x.id).length, outs = edges.filter((e) => e.from === x.id).length;
    const role = !ins && outs ? "play" : ins && !outs ? "flag" : outs > 1 ? "git-branch" : "circle-dot";
    const ro = obj(rawNodes[k]);
    x.icon = topicIcon(x.title, typeof rawNodes[k] === "string" ? undefined : ro.icon, 16, role);
  }
  const views = arr(o.views ?? o.scenarios ?? o.levels).slice(0, 8).map((v) => { const vo = obj(v); return { label: s(vo.label ?? vo.name ?? vo.title, 30), on: arr(vo.on ?? vo.active ?? vo.nodes ?? vo.highlight).map((x) => s(x, 60)).filter((x) => ids.has(x)), stats: arr(vo.stats).slice(0, 4).map((st) => { const so = obj(st); return { label: s(so.label, 40), value: s(so.value, 120) }; }), note: s(vo.note ?? vo.text ?? vo.example, 300) }; }).filter((v) => v.label);
  const dir = "down";
  const data = { dir, edges, views, nodes: nodes.map((x) => ({ id: x.id, ...(x.rank !== undefined ? { rank: x.rank } : {}) })) };
  const nodeHtml = nodes.map((x) => `<div class="nxk-fnode" data-id="${esc(x.id)}"${x.tone ? ` data-tone="${x.tone}"` : ""}${x.size ? ` data-size="${x.size}"` : ""}${x.shape ? ` data-shape="${x.shape}"` : ""}${x.chips.length ? ' data-group="1"' : ""} tabindex="0">${x.icon ? `<span class="nxk-fnode-ico">${x.icon}</span>` : ""}${x.eyebrow ? `<div class="nxk-fnode-eyebrow">${esc(x.eyebrow)}</div>` : ""}<div class="nxk-fnode-title" data-edit="title">${esc(x.title)}</div>${x.text ? `<div class="nxk-fnode-text" data-edit="text">${esc(x.text)}</div>` : ""}${x.chips.length ? `<div class="nxk-fnode-chips">${x.chips.map((c) => `<span>${esc(c)}</span>`).join("")}</div>` : ""}</div>`).join("");
  const tabs = views.length ? `<div class="nxk-seg" role="tablist" aria-label="Views">${views.map((v, i) => `<button type="button" role="tab" data-view="${i}" aria-selected="${i === 0}">${esc(v.label)}</button>`).join("")}</div>` : "";
  const bar = `<div class="nxk-flow-bar">${o.title ? `<div class="nxk-flow-title">${inline(o.title)}</div>` : ""}${tabs}<div class="nxk-flow-tools"><button type="button" class="nxk-tool" data-flow="edit" aria-pressed="false" title="Edit: drag, rename, add, connect">${icon("pencil", 14)}<span>Edit</span></button></div></div>`;
  const foot = views.length ? `<div class="nxk-flow-foot" data-flow-info></div>` : "";
  // look "sketch": a whiteboard drawing; one SVG displacement filter wobbles the node borders and the connectors
  const sketch = /sketch|hand|rough|whiteboard/i.test(s(o.look ?? o.style ?? o.variant, 20)), rid = sketch ? id("rough") : "";
  const rough = sketch ? `<svg class="nxk-rough-defs" width="0" height="0" aria-hidden="true" focusable="false"><filter id="${rid}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="${(rid.length * 7) % 97}"/><feDisplacementMap in="SourceGraphic" scale="2.4"/></filter></svg>` : "";
  return `<figure class="nxk-flow" data-nxk-flow data-dir="${dir}"${sketch ? ` data-look="sketch" style="--nxk-rough:url(#${rid})"` : ""} data-spec="${esc(JSON.stringify(data))}">${rough}${bar}<div class="nxk-flow-scroll"><div class="nxk-flow-stage">${nodeHtml}</div></div>${foot}${o.caption ? `<figcaption class="nxk-chart-cap">${inline(o.caption)}</figcaption>` : ""}</figure>`;
}
