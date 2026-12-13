/**
 * Built-in components: twelve pre-designed, pre-spaced, pre-animated NTL
 * templates. The model never writes their markup; it picks one and supplies JSON,
 * so a stats row, a timeline or a comparison costs ~30 output tokens instead of
 * ~600 and always follows the spacing and alignment guidelines.
 *
 * Use them from a block:  <netra-ui title="..." use="stat-grid">{"items":[...]}</netra-ui>
 */

export interface BuiltinTemplate {
  /** Template source (NTL). */
  source: string;
  /** One line for the prompt: shape of the JSON it expects. */
  schema: string;
  /** When to reach for it. */
  use: string;
}

import { normalizeScene3D } from "../three/spec.js";
import { cleanLatex } from "../math/katex.js";
import { normalizeQuiz } from "../quiz/spec.js";
import { normalizeUi } from "../uikit/render.js";

/** A block's JSON as a UI tree of one component type (`{...}` becomes `{type, ...}`; an `{items:[...]}` wrapper is unwrapped). */
const asUi = (type?: string) => (data: unknown) => {
  const d = data && typeof data === "object" && !Array.isArray(data) && Object.keys(data).length === 1 && Array.isArray((data as { items?: unknown }).items) && !type ? (data as { items: unknown[] }).items : data;
  if (!type) return normalizeUi(d);
  const o = d && typeof d === "object" && !Array.isArray(d) ? (d as Record<string, unknown>) : { data: d };
  return normalizeUi({ ...o, type });
};

const row = "nx-row nx-gap-3 nx-items-center";

/**
 * Data preparation that runs before a built-in renders: untrusted JSON becomes a
 * bounded, repaired value. Returns null when there is nothing safe to render.
 */
export const BUILTIN_PREPARE: Record<string, (data: unknown) => unknown | null> = {
  ui: asUi(),
  flowchart: asUi("Flowchart"),
  chart: asUi("Chart"),
  "data-table": asUi("Table"),
  scene3d: (data) => normalizeScene3D(data),
  quiz: (data) => {
    // Idempotent: already-prepared data ({ quiz }) passes straight through.
    const inner = data && typeof data === "object" && "quiz" in data ? (data as { quiz: unknown }).quiz : data;
    const quiz = normalizeQuiz(inner);
    return quiz ? { quiz } : null;
  },
  formula: (data) => {
    const o = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const latex = cleanLatex(o.latex);
    if (!latex) return null;
    const notes = (Array.isArray(o.notes) ? o.notes : []).slice(0, 8).map((n) => {
      const r = (n && typeof n === "object" ? n : {}) as Record<string, unknown>;
      return { symbol: cleanLatex(r.symbol, 60), meaning: String(r.meaning ?? "").replace(/\s+/g, " ").trim().slice(0, 140) };
    }).filter((n) => n.symbol && n.meaning);
    return { latex, title: String(o.title ?? "").slice(0, 80), caption: String(o.caption ?? "").slice(0, 240), display: o.display !== false, notes };
  },
  derivation: (data) => {
    const o = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const items = (Array.isArray(o.steps) ? o.steps : Array.isArray(o.items) ? o.items : []).slice(0, 8).map((s) => {
      const r = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
      return { latex: cleanLatex(r.latex), note: String(r.note ?? "").replace(/\s+/g, " ").trim().slice(0, 200) };
    }).filter((s) => s.latex);
    return items.length ? { title: String(o.title ?? "").slice(0, 80), items } : null;
  },
};

/** Apply a template's data preparation (identity for templates without one). */
export function prepareTemplateData(id: string, data: unknown): unknown | null {
  const prepare = BUILTIN_PREPARE[id];
  return prepare ? prepare(data) : data;
}

export const BUILTIN_TEMPLATES: Record<string, BuiltinTemplate> = {
  ui: {
    schema: '{"type":"Grid","children":[{"type":"Stat","label","value","delta?"},{"type":"Card","title","children":[...]}]} (any tree from the UI catalogue)',
    use: "Compose any interface from the UI catalogue (cards, grids, tabs, accordions, tables, charts, forms, badges, alerts, steps...). The default for dashboards, comparisons, reports, settings, FAQs and anything app-like.",
    source: `{{this | uikit}}`,
  },
  flowchart: {
    schema: '{"title?","dir?":"down","nodes":[{"id","title","text?","eyebrow?","icon?","tone?","chips?":[..],"size?":"wide|full"}],"edges":["a>b","b~>c:label",{"from","to","label?","style?":"dashed"}],"views?":[{"label","on":[ids],"stats?":[{"label","value"}],"note?"}],"caption?"}',
    use: "Architecture, pipelines, agent hierarchies, decision flows and org charts as clean card diagrams with square connectors, branch lines and dashed side loops; `views` add tabs that light up parts (Simple / Moderate / Deep). The reader can edit it (drag, rename, add, connect).",
    source: `{{this | uikit}}`,
  },
  chart: {
    schema: '{"kind":"bar|line|area|pie|donut|scatter|hbar|stacked","labels":[..],"series":[{"name","values":[..]}],"title?","unit?","prefix?","caption?"} or {"kind","data":[{"label","value"}]}',
    use: "A clean data chart (SVG) with axes, legend and hover values. Bars for categories, line/area for trends, hbar for rankings, donut for shares (5 or fewer parts).",
    source: `{{this | uikit}}`,
  },
  "data-table": {
    schema: '{"columns":["Name",{"key","label","format?":"number|currency|percent|date|badge"}],"rows":[[..]|{..}],"title?","caption?","pageSize?":10}',
    use: "Tabular data with sortable headers, search, pages, right-aligned numbers and status badges. Prefer over the plain table for more than 5 rows or any numbers.",
    source: `{{this | uikit}}`,
  },
  "stat-grid": {
    schema: '{"items":[{"label","value","delta?":0.12,"icon?":"trending-up","hint?"}]}',
    use: "KPIs, key numbers, quick facts. Delta is a ratio; positive is green, negative red.",
    source: `<div class="nx-grid nx-gap-4 nx-stagger">{{#each items}}<div class="nx-card nx-stack nx-gap-3"><div class="nx-row nx-justify-between nx-items-center" style="flex-wrap:nowrap"><span class="nx-stat-label">{{label}}</span>{{#if icon}}<span class="nx-icon-box">{{icon | icon}}</span>{{/if}}</div><div class="nx-stat-value">{{value}}</div>{{#if delta}}<div class="nx-row nx-gap-1 nx-items-center" style="font-size:.85rem;font-weight:600;color:{{#if delta > 0}}#34d399{{else}}#f87171{{/if}}">{{#if delta > 0}}<span class="nx-icon" data-icon="trending-up"></span>{{else}}<span class="nx-icon" data-icon="trending-down"></span>{{/if}}{{delta | percent}}</div>{{/if}}{{#if hint}}<span class="nx-muted" style="font-size:.8rem">{{hint}}</span>{{/if}}</div>{{/each}}</div>`,
  },
  "feature-cards": {
    schema: '{"items":[{"icon","title","text"}]}',
    use: "Features, benefits, categories, key ideas (3 to 6 items).",
    source: `<div class="nx-grid nx-gap-4 nx-stagger">{{#each items}}<div class="nx-card nx-stack nx-gap-3"><span class="nx-icon-box">{{icon | icon}}</span><div class="nx-h3">{{title}}</div><p class="nx-muted" style="margin:0">{{text}}</p></div>{{/each}}</div>`,
  },
  steps: {
    schema: '{"items":[{"title","text?","icon?"}]}',
    use: "Ordered how-to steps, a process or a procedure, drawn as a coloured flowchart (give each step a lucide icon name when one fits).",
    source: `<ol class="nx-flow nx-stagger">{{#each items}}<li><span class="nx-flow-node" aria-hidden="true">{{#if icon}}{{icon | icon}}{{else}}{{@n}}{{/if}}</span><div class="nx-flow-card"><div class="nx-flow-step">Step {{@n}}</div><div class="nx-flow-title">{{title}}</div>{{#if text}}<p class="nx-flow-text">{{text}}</p>{{/if}}</div></li>{{/each}}</ol>`,
  },
  timeline: {
    schema: '{"items":[{"when","title","text?"}]}',
    use: "History, roadmap, milestones, sequence of events.",
    source: `<div class="nx-stack nx-gap-5 nx-stagger" style="border-left:2px solid var(--nx-border);padding-left:var(--nx-s5);margin-left:var(--nx-s2)">{{#each items}}<div style="position:relative"><span style="position:absolute;left:calc(-1*(var(--nx-s5) + 6px));top:5px;width:10px;height:10px;border-radius:50%;background:var(--nx-primary);box-shadow:0 0 0 4px color-mix(in srgb,var(--nx-primary) 25%,transparent)"></span><div class="nx-eyebrow">{{when}}</div><div class="nx-h3">{{title}}</div>{{#if text}}<p class="nx-muted" style="margin:var(--nx-s1) 0 0">{{text}}</p>{{/if}}</div>{{/each}}</div>`,
  },
  compare: {
    schema: '{"columns":[{"name","icon?","tag?","points":["..."],"verdict?"}]}',
    use: "Side-by-side comparison of 2 to 3 options with pros or traits.",
    source: `<div class="nx-grid-2 nx-gap-4 nx-stagger">{{#each columns}}<div class="nx-card nx-stack nx-gap-3"><div class="${row}" style="flex-wrap:nowrap">{{#if icon}}<span class="nx-icon-box">{{icon | icon}}</span>{{/if}}<div class="nx-h3 nx-grow">{{name}}</div>{{#if tag}}<span class="nx-badge">{{tag}}</span>{{/if}}</div><ul class="nx-stack nx-gap-2" style="list-style:none;margin:0;padding:0">{{#each points}}<li class="nx-row nx-gap-2 nx-items-start" style="flex-wrap:nowrap"><span class="nx-icon" style="color:var(--nx-primary);margin-top:2px" data-icon="check"></span><span>{{this}}</span></li>{{/each}}</ul>{{#if verdict}}<hr class="nx-divider"><p class="nx-muted" style="margin:0">{{verdict}}</p>{{/if}}</div>{{/each}}</div>`,
  },
  callout: {
    schema: '{"tone?":"info|success|warn|danger","title?","text","icon?"}',
    use: "A key takeaway, warning, tip or definition worth setting apart.",
    source: `<div class="nx-card nx-row nx-gap-3 nx-items-start nx-rise-in" style="flex-wrap:nowrap;--tone:{{#if tone == "success"}}#34d399{{else}}{{#if tone == "warn"}}#fbbf24{{else}}{{#if tone == "danger"}}#f87171{{else}}var(--nx-primary){{/if}}{{/if}}{{/if}};border-color:color-mix(in srgb,var(--tone) 40%,transparent);background:color-mix(in srgb,var(--tone) 10%,transparent)"><span class="nx-icon-box" style="color:var(--tone);background:color-mix(in srgb,var(--tone) 18%,transparent);border-color:color-mix(in srgb,var(--tone) 35%,transparent)">{{icon | default:info | icon}}</span><div class="nx-stack nx-gap-1 nx-grow">{{#if title}}<div class="nx-h3">{{title}}</div>{{/if}}<p style="margin:0">{{text}}</p></div></div>`,
  },
  chips: {
    schema: '{"items":[{"label","ask?","icon?"}]}',
    use: "Suggested follow-up questions. Clicking sends `ask` (or the label) as the next message. Put at the very end.",
    source: `<div class="nx-row nx-gap-2 nx-stagger">{{#each items}}<button type="button" class="nx-btn nx-btn-ghost" data-nx-action="ask"{{#if ask}} data-nx-text="{{ask}}"{{/if}}>{{#if icon}}{{icon | icon}}{{/if}}{{label}}</button>{{/each}}</div>`,
  },
  "kv-list": {
    schema: '{"title?","items":[{"key","value","icon?"}]}',
    use: "Specs, properties, definitions, a compact fact sheet.",
    source: `<div class="nx-card nx-stack nx-gap-3">{{#if title}}<div class="nx-h3">{{title}}</div>{{/if}}<dl class="nx-stack nx-gap-1" style="margin:0">{{#each items}}<div class="nx-row nx-justify-between nx-gap-3" style="flex-wrap:nowrap;padding-block:var(--nx-s2);border-bottom:1px solid var(--nx-border)"><dt class="nx-row nx-gap-2 nx-items-center nx-muted" style="flex-wrap:nowrap">{{#if icon}}{{icon | icon}}{{/if}}{{key}}</dt><dd style="margin:0;font-weight:600;text-align:right">{{value}}</dd></div>{{/each}}</dl></div>`,
  },
  "progress-bars": {
    schema: '{"items":[{"label","value":0-100,"note?"}]}',
    use: "Percentages, skill levels, completion, distributions. Bars animate in.",
    source: `<div class="nx-card nx-stack nx-gap-4">{{#each items}}<div class="nx-stack nx-gap-2"><div class="nx-row nx-justify-between"><span style="font-weight:600">{{label}}</span><span class="nx-muted">{{value | pct}}</span></div><div style="height:8px;border-radius:99px;background:var(--nx-border);overflow:hidden"><i style="display:block;height:100%;width:{{value | pct}};border-radius:inherit;transform-origin:left;background:linear-gradient(90deg,var(--nx-primary),var(--nx-accent));animation:nx-grow-x .9s cubic-bezier(.2,.7,.2,1) {{@delay}} both"></i></div>{{#if note}}<span class="nx-muted" style="font-size:.8rem">{{note}}</span>{{/if}}</div>{{/each}}</div>`,
  },
  hero: {
    schema: '{"scene?":"sunrise|sunset|aurora|night","eyebrow?","title","text?","actions?":[{"label","ask?"}]}',
    use: "An opening banner or a memorable summary on an atmospheric background (a sun that rises, an aurora).",
    source: `<section class="nx-scene nx-{{scene | default:sunrise}} nx-stack nx-gap-3 nx-justify-center">{{#if eyebrow}}<span class="nx-eyebrow" style="color:#fff;opacity:.85">{{eyebrow}}</span>{{/if}}<h2 class="nx-h2 nx-rise-in" style="color:#fff;text-shadow:0 2px 24px rgba(0,0,0,.35)">{{title}}</h2>{{#if text}}<p class="nx-lead nx-rise-in" style="--d:.12s;color:rgba(255,255,255,.88)">{{text}}</p>{{/if}}{{#if actions}}<div class="nx-row nx-gap-2 nx-mt-2">{{#each actions}}<button type="button" class="nx-btn" data-nx-action="ask"{{#if ask}} data-nx-text="{{ask}}"{{/if}}>{{label}}</button>{{/each}}</div>{{/if}}</section>`,
  },
  table: {
    schema: '{"columns":["..."],"rows":[["..."]]}',
    use: "Tabular data with a few columns and rows.",
    source: `<div class="nx-card nx-scroll-x" style="padding:0"><table class="nx-table"><thead><tr>{{#each columns}}<th>{{this}}</th>{{/each}}</tr></thead><tbody>{{#each rows}}<tr>{{#each this}}<td>{{this}}</td>{{/each}}</tr>{{/each}}</tbody></table></div>`,
  },
  story: {
    schema: '{"steps":[{"title","text?","ms?"}]}',
    use: "A narrated walkthrough the reader PLAYS: top-right play button, segmented timeline, the current step highlighted and centred while its text is read word by word. Only when the direction enables narration.",
    source: `<div id="nxs" class="nx-stack nx-gap-3">{{#each steps}}<div id="s{{@index}}" data-nx-part class="nx-row nx-gap-3 nx-items-start" style="flex-wrap:nowrap;padding:var(--nx-s3);border-radius:calc(var(--nx-radius)*.7);border:1px solid var(--nx-border);background:var(--nx-surface)"><span class="nx-avatar">{{@n}}</span><div class="nx-stack nx-gap-1 nx-grow"><div class="nx-h3">{{title}}</div>{{#if text}}<p class="nx-muted" style="margin:0">{{text}}</p>{{/if}}</div></div>{{/each}}</div><script>(function(){var d={{steps | jsonraw}};NX.story("#nxs",{steps:d.map(function(s,i){return{title:"Step "+(i+1),text:s.title+(s.text?". "+s.text:""),focus:"#s"+i,ms:s.ms}})})})();</script>`,
  },
  quiz: {
    schema: '{"title?":"Check yourself","passMark?":60,"questions":[{"type":"mcq","q":"...","options":["..",".."],"answer":1,"explain":"why"},{"type":"multi","options":[..],"answer":[0,2]},{"type":"truefalse","answer":true},{"type":"short","accept":["ATP"]},{"type":"open","keyPoints":["energy","oxygen"],"sample":"a strong answer"}]}',
    use: "A LIVE quiz: instant right/wrong feedback with explanations, rubric-scored open answers, a running score, a final result with a per-question review, retry, and a button that asks the assistant to explain what was missed. Only when the director enables quizzes.",
    source: `<div class="nx-quiz" data-nx-quiz></div><script>(function(){var s=document.currentScript,h=s&&s.previousElementSibling;if(h&&window.NXQ)window.NXQ.mount(h,{{quiz | jsonraw}});})();</script>`,
  },
  formula: {
    schema: '{"latex":"E = mc^2","title?":"Mass-energy equivalence","caption?","display?":true,"notes?":[{"symbol":"m","meaning":"mass in kilograms"}]}',
    use: "ONE important equation, typeset beautifully (KaTeX), with an optional legend explaining each symbol. LaTeX only, no $ delimiters.",
    source: `<div class="nx-card nx-formula-card nx-stack nx-gap-4 nx-rise-in">{{#if title}}<div class="nx-eyebrow">{{title}}</div>{{/if}}<div class="nx-math" data-nx-math="{{latex}}"{{#if display}} data-display="1"{{/if}}>{{latex}}</div>{{#if caption}}<p class="nx-muted" style="margin:0">{{caption}}</p>{{/if}}{{#if notes}}<div class="nx-grid-3 nx-gap-3">{{#each notes}}<div class="nx-row nx-gap-2 nx-items-baseline" style="flex-wrap:nowrap"><span class="nx-math" data-nx-math="{{symbol}}" style="min-width:2.2em">{{symbol}}</span><span class="nx-muted" style="font-size:.85rem">{{meaning}}</span></div>{{/each}}</div>{{/if}}</div>`,
  },
  derivation: {
    schema: '{"title?":"Solving for x","steps":[{"latex":"ax^2+bx+c=0","note":"Start with the quadratic."}]}',
    use: "A step-by-step derivation or worked solution: each line is a typeset equation with a short reason. Lines appear in sequence.",
    source: `<div class="nx-card nx-formula-card nx-stack nx-gap-4">{{#if title}}<div class="nx-eyebrow">{{title}}</div>{{/if}}<ol class="nx-stack nx-gap-3 nx-stagger" style="list-style:none;margin:0;padding:0">{{#each items}}<li class="nx-row nx-gap-3 nx-items-start" style="flex-wrap:nowrap"><span class="nx-avatar" style="--nx-avatar:2em">{{@n}}</span><div class="nx-stack nx-gap-1 nx-grow"><div class="nx-math" data-nx-math="{{latex}}" data-display="1" style="text-align:left;font-size:1.25em;padding:0">{{latex}}</div>{{#if note}}<p class="nx-muted" style="margin:0;font-size:.88rem">{{note}}</p>{{/if}}</div></li>{{/each}}</ol></div>`,
  },
  scene3d: {
    schema: '{"asset?":"rocket|planet|solar-system|atom|gear-train|dna|system","params?":{},"parts?":[...],"steps?":[{"title","text","focus":["group"],"explode":0.8}],"height?":380}',
    use: "A real-time 3D scene on a transparent background with rotate / zoom / pan gestures, an Explode button and optional narrated steps. Only when the direction enables 3D; see 3D SCENES.",
    source: `<div class="nx3d" data-nx3d="1" data-spec="{{this | json}}" style="min-height:{{height | default:380}}px"></div>`,
  },
  pipeline: {
    schema: '{"items":[{"title","text?","icon?"}]}',
    use: "A top-to-bottom flow of stages (request path, data pipeline, lifecycle). Stages pulse in sequence.",
    source: `<div class="nx-stack nx-gap-3 nx-items-stretch nx-stagger">{{#each items}}{{#unless @first}}<span class="nx-icon nx-muted nx-self-center" data-icon="arrow-down"></span>{{/unless}}<div class="nx-card nx-stack nx-gap-2 nx-grow nx-items-center nx-text-center" style="min-width:140px">{{#if icon}}<span class="nx-icon-box nx-glow">{{icon | icon}}</span>{{/if}}<div class="nx-h3">{{title}}</div>{{#if text}}<p class="nx-muted" style="margin:0;font-size:.85rem">{{text}}</p>{{/if}}</div>{{/each}}</div>`,
  },
};

export const BUILTIN_TEMPLATE_IDS = Object.keys(BUILTIN_TEMPLATES);

/** id to source, ready for `new TemplateRegistry(...)`. */
export function builtinSources(): Record<string, string> {
  return Object.fromEntries(Object.entries(BUILTIN_TEMPLATES).map(([id, t]) => [id, t.source]));
}

/** Prompt catalogue: one line per component with its JSON shape. */
export function buildBuiltinCatalog(exclude: string[] = []): string {
  return Object.entries(BUILTIN_TEMPLATES)
    .filter(([id]) => !exclude.includes(id))
    .map(([id, t]) => `- ${id} ${t.schema}: ${t.use}`)
    .join("\n");
}
