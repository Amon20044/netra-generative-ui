/**
 * Predefined layouts: whole answers with their places decided in advance. The model fills named slots with data only (the fewest
 * tokens), the layout decides order, rows and spacing, and a slot left empty simply is not drawn, so nothing looks unfinished.
 *
 *   {"type":"Dashboard","kpis":[["Revenue","$48k",0.12],["Churn","2.1%",-0.3]],"chart":{...},"table":{...},"insights":["..."]}
 *
 * Each layout expands into ordinary catalogue components, so everything downstream (pruning, rendering, the runtime, themes) is the
 * same code path as a hand-composed tree.
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const first = (o: Obj, ...keys: string[]): unknown => { for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== "") return o[k]; return undefined; };

export interface UiLayoutDoc {
  name: string;
  /** Slots in the order they are drawn. */
  slots: string;
  use: string;
  aliases?: string[];
}

export const UI_LAYOUTS: UiLayoutDoc[] = [
  { name: "Dashboard", slots: "{summary?, kpis?:[[label,value,delta?,trend?]...], chart?|charts?:[...], table?, insights?:[text], actions?:[{label,ask}]}", use: "Numbers at a glance: KPIs, then a chart, then the table, then what it means.", aliases: ["Overview", "KpiDashboard", "Analytics", "MetricsDashboard"] },
  { name: "Report", slots: "{summary?, highlights?:[[label,value,delta?]], sections?:[{title, text?, items?:[text], chart?, table?}], sources?:[text], actions?}", use: "A written analysis in sections, each with its own evidence.", aliases: ["Analysis", "Brief", "Writeup", "Research"] },
  { name: "Compare", slots: "{items:[{name, tagline?, price?, badge?, pros?:[text], cons?:[text], best?:true}], criteria?:[{label, values:[per item]}], verdict?}", use: "Two to three options side by side, then the criteria table and a verdict.", aliases: ["Comparison", "Versus", "Vs", "PlanPicker"] },
  { name: "Detail", slots: "{title, subtitle?, image?, badges?:[text], stats?:[[label,value]], facts?:[[key,value]], body?, timeline?:[{when,title,text?}], actions?}", use: "One thing in depth: a person, product, place or concept.", aliases: ["Entity", "ProductDetail", "Spotlight", "ProfilePage"] },
  { name: "Guide", slots: "{summary?, steps:[{title,text?}|text], tips?:[text], warning?, code?:{lang,code}, actions?}", use: "How to do something: steps, tips, one warning, optional code.", aliases: ["Tutorial", "Recipe", "Playbook", "Walkthrough", "HowToGuide"] },
  { name: "TopSplit", slots: "{top?, left?, right?, bottom?, ratio?:'50/50|60/40|40/60|70/30|30/70'}", use: "Top + left/right + bottom regions for any reusable or custom component.", aliases: ["TopLeftRight", "Workspace", "HeaderSplit", "ShellLayout", "PageLayout"] },
  { name: "Bento", slots: "{cols?:2|3|4, cells:[{span?:1-4, rowSpan?:1-2, area?:'full|wide|left|right|top-left|top-right', title?, child|children}]}", use: "Asymmetric bento of reusable components; stacks on phones.", aliases: ["BentoGrid", "AsymmetricGrid", "Mosaic", "DashboardGrid"] },
];

const LAYOUT_INDEX = new Map<string, string>();
for (const l of UI_LAYOUTS) for (const n of [l.name, ...(l.aliases ?? [])]) LAYOUT_INDEX.set(n.toLowerCase().replace(/[^a-z0-9]/g, ""), l.name);

/** The canonical layout name for anything a model writes (`dashboard`, `KpiDashboard`, `layout:"overview"`), else undefined. */
export function resolveUiLayout(raw: unknown): string | undefined {
  return typeof raw === "string" ? LAYOUT_INDEX.get(raw.toLowerCase().replace(/[^a-z0-9]/g, "")) : undefined;
}

// ------------------------------------------------------------ slot fillers (raw trees; normalizeUi does the rest)

/** `["Revenue","$48k",0.12,[1,2,3]]`, `{label,value}` or `"Revenue: $48k"` become a Stat. */
function stat(v: unknown): Obj | null {
  if (Array.isArray(v)) { const [label, value, delta, trend] = v; return text(value) ? { type: "Stat", label: text(label), value: text(value), delta, trend: Array.isArray(trend) ? trend : undefined } : null; }
  if (isObj(v)) return { type: "Stat", ...v };
  const m = /^\s*([^:]{1,60}):\s*(.+)$/.exec(text(v));
  return m ? { type: "Stat", label: m[1]!.trim(), value: m[2]!.trim() } : null;
}
const stats = (v: unknown, cap = 6): Obj | null => { const kids = list(v).slice(0, cap).map(stat).filter(Boolean); return kids.length ? { type: "Grid", children: kids } : null; };

function chart(v: unknown): Obj | null { return isObj(v) ? { type: "Chart", ...v } : null; }
function charts(o: Obj): Obj | null {
  const all = [...list(o.chart), ...list(o.charts)].map(chart).filter(Boolean);
  return all.length > 1 ? { type: "Grid", children: all.slice(0, 3) } : all[0] ?? null;
}
function table(v: unknown): Obj | null { return isObj(v) ? { type: "Table", ...v } : Array.isArray(v) && v.length && isObj(v[0]) ? { type: "Table", rows: v } : null; }
const bullets = (v: unknown, icon?: string): Obj | null => { const items = list(v).map((x) => (isObj(x) ? x : text(x))).filter((x) => (typeof x === "string" ? x : true)); return items.length ? { type: "List", items, icon } : null; };
const para = (v: unknown, muted = false): Obj | null => (text(v) ? { type: "Text", text: text(v), muted } : null);
function actions(v: unknown): Obj | null {
  const btns = list(v).slice(0, 4).map((a, i) => (isObj(a) ? { type: "Button", variant: i === 0 ? "primary" : "secondary", ...a } : text(a) ? { type: "Button", label: text(a), ask: text(a), variant: i === 0 ? "primary" : "secondary" } : null)).filter(Boolean);
  return btns.length ? { type: "Row", children: btns } : null;
}
const pairs = (v: unknown): Obj | null => {
  const items = Array.isArray(v) ? v.map((x) => (Array.isArray(x) ? { key: text(x[0]), value: x[1] } : x)) : isObj(v) ? Object.entries(v).map(([key, value]) => ({ key, value })) : [];
  return items.length ? { type: "KeyValue", items } : null;
};
const stack = (...kids: (Obj | null | undefined)[]): Obj => ({ type: "Stack", gap: "lg", children: kids.filter(Boolean) });

const EXPAND: Record<string, (o: Obj) => Obj> = {
  Dashboard: (o) => stack(para(first(o, "summary", "lead", "text")), stats(first(o, "kpis", "stats", "metrics")), charts(o), table(o.table), (() => { const b = bullets(first(o, "insights", "notes", "takeaways"), "sparkles"); return b ? { type: "Card", title: text(o.insightsTitle) || "What it means", children: [b] } : null; })(), actions(o.actions)),

  Report: (o) => stack(
    para(first(o, "summary", "lead", "text")),
    stats(first(o, "highlights", "kpis", "stats"), 3),
    ...list(o.sections).slice(0, 8).map((sv) => {
      if (!isObj(sv)) return para(sv);
      const kids = [para(first(sv, "text", "body")), bullets(sv.items), chart(sv.chart), table(sv.table)].filter(Boolean);
      return kids.length ? { type: "Section", title: first(sv, "title", "heading"), children: kids } : null;
    }),
    (() => { const b = bullets(o.sources, "link"); return b ? { type: "Section", title: "Sources", children: [b] } : null; })(),
    actions(o.actions),
  ),

  Compare: (o) => {
    const items = list(first(o, "items", "options", "plans")).filter(isObj).slice(0, 3);
    const cards = items.map((it) => ({
      type: "Card", title: first(it, "name", "title"), description: first(it, "tagline", "description"), tone: it.best || it.recommended ? "primary" : undefined,
      badge: it.badge ?? (it.best || it.recommended ? { text: "Best pick", tone: "primary" } : undefined),
      children: [para(it.price), bullets(it.pros, "check"), bullets(it.cons, "minus")].filter(Boolean),
    }));
    const crit = list(o.criteria).filter(isObj).slice(0, 20);
    const names = items.map((it) => text(first(it, "name", "title")));
    const grid = cards.length ? { type: "Grid", children: cards } : null;
    const tbl = crit.length && names.length ? { type: "Table", columns: ["", ...names], rows: crit.map((c) => [text(first(c, "label", "name")), ...names.map((_, i) => list(c.values)[i] ?? "")]) } : null;
    const verdict = text(o.verdict) ? { type: "Alert", tone: "good", title: "Verdict", text: text(o.verdict) } : null;
    return stack(para(o.summary), grid, tbl, verdict, actions(o.actions));
  },

  Detail: (o) => {
    const badges = list(o.badges).map(text).filter(Boolean).slice(0, 6).map((b) => ({ type: "Badge", text: b }));
    const head = { type: "Card", title: first(o, "title", "name"), description: first(o, "subtitle", "tagline"), icon: o.icon, children: [
      typeof o.image === "string" ? { type: "Image", src: o.image, alt: text(first(o, "title", "name")) } : null,
      badges.length ? { type: "Row", children: badges } : null,
      para(first(o, "body", "text", "summary")),
    ].filter(Boolean) };
    const tl = list(o.timeline).length ? { type: "Timeline", items: list(o.timeline) } : null;
    return stack(head, stats(o.stats, 3), pairs(first(o, "facts", "details", "specs")), tl, actions(o.actions));
  },

  Guide: (o) => {
    const steps = list(o.steps).slice(0, 20);
    const code = isObj(o.code) ? { type: "Code", ...o.code } : text(o.code) ? { type: "Code", code: text(o.code) } : null;
    const tips = bullets(o.tips, "lightbulb");
    return stack(para(first(o, "summary", "lead")), steps.length ? { type: "Steps", items: steps } : null, code, tips ? { type: "Card", title: "Tips", children: [tips] } : null, text(o.warning) ? { type: "Alert", tone: "warn", text: text(o.warning) } : null, actions(o.actions));
  },

  TopSplit: (o) => {
    const region = (v: unknown): Obj | null => {
      if (!v) return null;
      if (Array.isArray(v)) {
        if (v.length === 0) return null;
        if (typeof v[0] === "string") return { type: "Stack", children: [v] };
        return v.length === 1 && isObj(v[0]) ? (v[0] as Obj) : { type: "Stack", children: v };
      }
      if (isObj(v)) return v;
      return para(v);
    };
    const top = region(first(o, "top", "header", "summary"));
    const left = region(first(o, "left", "main", "primary", "sidebar"));
    const right = region(first(o, "right", "aside", "secondary", "detail"));
    const bottom = region(first(o, "bottom", "footer"));
    const middle = left && right
      ? { type: "Split", ratio: text(o.ratio) || "60/40", gap: o.gap, children: [left, right] }
      : left ?? right;
    return stack(top, middle, bottom, actions(o.actions));
  },

  Bento: (o) => {
    const cols = typeof o.cols === "number" && o.cols >= 2 && o.cols <= 4 ? Math.round(o.cols) : 3;
    const rawCells = list(first(o, "cells", "items", "tiles", "children")).slice(0, 12);
    const areaSpan = (area: string): { span: number; rowSpan?: number } => {
      const a = area.toLowerCase().replace(/[^a-z]/g, "");
      if (a === "full" || a === "top" || a === "bottom") return { span: cols };
      if (a === "wide" || a === "main" || a === "left" || a === "topleft" || a === "bottomleft") return { span: Math.min(cols, cols >= 3 ? 2 : 1) };
      if (a === "tall" || a === "sidebar") return { span: 1, rowSpan: 2 };
      return { span: 1 };
    };
    const kids = rawCells.map((entry) => {
      if (!isObj(entry)) return entry;
      const fromArea = typeof entry.area === "string" ? areaSpan(entry.area) : undefined;
      const span = typeof entry.span === "number" ? Math.max(1, Math.min(cols, Math.round(entry.span))) : fromArea?.span ?? 1;
      const rowSpan = typeof entry.rowSpan === "number" ? Math.max(1, Math.min(3, Math.round(entry.rowSpan))) : fromArea?.rowSpan;
      // Direct component node with span metadata
      if (typeof entry.type === "string" && entry.type !== "Cell") {
        return { ...entry, span, ...(rowSpan ? { rowSpan } : {}) };
      }
      // Slot wrapper { title?, badge?, tone?, span?, area?, child | children | content }
      const inner = entry.child !== undefined ? [entry.child] : list(first(entry, "children", "content"));
      if (!inner.length && !text(entry.title) && !text(entry.text)) return null;
      if (inner.length === 1 && isObj(inner[0]) && !entry.title && !entry.badge && !entry.tone) {
        return { ...(inner[0] as Obj), span, ...(rowSpan ? { rowSpan } : {}) };
      }
      return {
        type: "Card",
        title: entry.title,
        description: entry.description,
        badge: entry.badge,
        tone: entry.tone,
        icon: entry.icon,
        text: entry.text,
        span,
        ...(rowSpan ? { rowSpan } : {}),
        ...(inner.length ? { children: inner } : {}),
      };
    }).filter(Boolean);
    return {
      type: "Grid",
      id: typeof o.id === "string" ? o.id : undefined,
      cols,
      bento: true,
      gap: o.gap,
      children: kids,
    };
  },
};

/** Expand a predefined layout into a plain component tree, or return null when the value is not a layout. */
export function expandUiLayout(raw: unknown): Obj | null {
  if (!isObj(raw)) return null;
  const name = resolveUiLayout(raw.type ?? raw.layout ?? raw.component);
  if (!name) return null;
  const props = isObj(raw.props) ? { ...raw.props, ...raw } : raw;
  return EXPAND[name]!(props);
}

/** The layouts as prompt lines. */
export function buildUiLayoutPrompt(): string {
  return UI_LAYOUTS.map((l) => `- ${l.name} ${l.slots}: ${l.use}`).join("\n");
}
