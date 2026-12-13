/**
 * Reference sections built from the package's own catalogues, so the docs list what the code ships. A Markdown page asks for one
 * with a `<!-- ref:name -->` comment. Used by the page renderer and by build-content.mjs.
 */
import { UI_BRANCHES, UI_COMPONENTS, UI_EXAMPLES, UI_LAYOUTS, UI_RECIPES, type UiComponentDoc } from "netra-engine/ui";
import { BUILTIN_TEMPLATES } from "netra-engine";

const picture = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#2b2b30"/><circle cx="58" cy="45" r="24" fill="#e7754a"/><rect x="92" y="23" width="44" height="44" rx="8" fill="#82d7ca"/></svg>');

/** One small example per component. Sample data only. */
const EXAMPLES: Record<string, unknown> = {
  Stack: { type: "Stack", gap: "sm", children: ["First line", "Second line"] },
  Row: { type: "Row", children: [{ type: "Badge", text: "Draft" }, { type: "Badge", text: "Reviewed", tone: "good" }] },
  Grid: { type: "Grid", children: [{ type: "Stat", label: "Open", value: "12" }, { type: "Stat", label: "Closed", value: "48" }, { type: "Stat", label: "Blocked", value: "2" }] },
  Card: { type: "Card", title: "Release 2.4", description: "Ships on Friday", badge: "on track", tone: "good", children: ["Two checks are left."] },
  Section: { type: "Section", eyebrow: "Week 12", title: "What changed", children: ["Search now ranks exact titles first."] },
  Separator: { type: "Stack", children: ["Above", { type: "Separator", label: "or" }, "Below"] },
  Heading: { type: "Heading", eyebrow: "Guide", text: "Set up sign in", level: 2 },
  Text: { type: "Text", text: "Supports **bold**, *italic*, `code` and [links](https://github.com/Amon20044/netra-generative-ui)." },
  Code: { type: "Code", title: "Install", lang: "bash", code: "npm install netra-engine" },
  Quote: { type: "Quote", text: "Show the data and let the reader decide.", cite: "Sample quote" },
  Kbd: { type: "Kbd", keys: ["Ctrl", "K"] },
  Badge: { type: "Badge", text: "New", tone: "primary", icon: "sparkles" },
  Alert: { type: "Alert", tone: "warn", title: "Check the region", text: "This setting applies to every user." },
  Stat: { type: "Stat", label: "Weekly signups", value: "1,204", delta: 0.08, hint: "Sample data", trend: [4, 6, 5, 8, 9, 12] },
  Progress: { type: "Progress", label: "Storage used", value: 68, hint: "68 of 100 GB" },
  Avatar: { type: "Avatar", name: "Sample Person", hint: "Maintainer" },
  Icon: { type: "Row", children: [{ type: "Icon", name: "rocket", size: 32 }, { type: "Icon", name: "shield-check", size: 32, tone: "good" }] },
  Image: { type: "Image", src: picture, alt: "A circle and a square", caption: "An inline sample image", ratio: "16/9" },
  List: { type: "List", icon: "check", items: ["Server route", "Chat view", { text: "Theme", hint: "optional" }] },
  KeyValue: { type: "KeyValue", items: [{ key: "Runtime", value: "Node 24" }, { key: "Region", value: "Europe" }] },
  Timeline: { type: "Timeline", items: [{ when: "March", title: "Design", tone: "good" }, { when: "April", title: "Build" }, { when: "May", title: "Launch" }] },
  Steps: { type: "Steps", items: [{ title: "Install", status: "done" }, { title: "Add a route", status: "current" }, { title: "Theme it", status: "todo" }] },
  Empty: { type: "Empty", icon: "inbox", title: "No orders yet", text: "New orders will appear here." },
  Table: { type: "Table", columns: ["Plan", { key: "price", label: "Price", format: "currency" }, "Status"], rows: [["Free", 0, "healthy"], ["Pro", 20, "in progress"]] },
  Chart: { type: "Chart", kind: "bar", labels: ["Q1", "Q2", "Q3", "Q4"], series: [{ name: "Orders", values: [32, 41, 38, 55] }] },
  Button: { type: "Row", children: [{ type: "Button", label: "Show details", ask: "Show the details" }, { type: "Button", label: "Repository", href: "https://github.com/Amon20044/netra-generative-ui", variant: "outline" }] },
  Accordion: { type: "Accordion", items: [{ title: "Does it work offline?", text: "The renderer does. The model does not.", open: true }, { title: "Which models?", text: "Any that streams text." }] },
  Tabs: { type: "Tabs", tabs: [{ label: "npm", children: [{ type: "Code", code: "npm install netra-engine" }] }, { label: "pnpm", children: [{ type: "Code", code: "pnpm add netra-engine" }] }] },
  Form: { type: "Form", title: "Team plan", fields: [{ name: "seats", label: "Seats", kind: "slider", min: 1, max: 50, value: 10 }, { name: "price", label: "Plan", kind: "radio", options: [{ label: "Starter", value: 12 }, { label: "Pro", value: 24 }], value: 24 }], results: [{ label: "Per month", expr: "seats * price", format: "currency" }, { label: "Per year, 15% off", expr: "seats * price * 12 * 0.85", format: "currency" }], submit: { label: "Compare plans", ask: "Compare the plans for {seats} seats" } },
  Flowchart: { type: "Flowchart", dir: "down", look: "sketch", nodes: [{ id: "a", title: "Build" }, { id: "b", title: "Test" }, { id: "c", title: "Ship", tone: "good" }], edges: ["a>b", "b>c"] },
  Html: { type: "Html", html: "<button class='tap'>Custom button in a sandbox</button>", css: ".tap{font:inherit;padding:8px 16px;border-radius:8px;border:1px solid #888;background:transparent;color:inherit}" },
};

const LAYOUT_EXAMPLES: Record<string, unknown> = {
  Dashboard: { type: "Dashboard", summary: "Sample store numbers.", kpis: [["Orders", "1,842", 0.09], ["Refunds", "1.4%", -0.2], ["Basket", "$38", 0.03]], chart: { kind: "line", labels: ["Mon", "Tue", "Wed", "Thu", "Fri"], series: [{ name: "Orders", values: [320, 340, 380, 370, 432] }] }, insights: ["Friday is the busiest day in this sample."] },
  Report: { type: "Report", summary: "A short sample review.", highlights: [["Uptime", "99.9%"], ["Incidents", "2"]], sections: [{ title: "Causes", items: ["An expired certificate", "A slow database query"] }, { title: "Next", text: "Automate renewal and add an index." }] },
  Compare: { type: "Compare", items: [{ name: "Starter", price: "$0", pros: ["Free"], cons: ["One project"] }, { name: "Team", price: "$20", pros: ["Shared projects"], best: true }], criteria: [{ label: "Seats", values: ["1", "10"] }], verdict: "Team fits a group of two or more." },
  Detail: { type: "Detail", title: "Aurora lamp", subtitle: "Desk lamp, sample product", badges: ["In stock"], stats: [["Power", "6 W"], ["Weight", "0.8 kg"]], facts: [["Material", "Aluminium"], ["Warranty", "2 years"]] },
  Guide: { type: "Guide", summary: "Publish a package.", steps: [{ title: "Bump the version" }, { title: "Run the tests" }, { title: "Publish" }], warning: "A published version cannot be overwritten.", code: { lang: "bash", code: "npm publish" } },
};

const fence = (lang: string, body: string) => "```" + lang + "\n" + body + "\n```";
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/</g, "&lt;");
const also = (aliases?: string[]) => (aliases?.length ? `Also accepted: ${aliases.map((a) => "`" + a + "`").join(", ")}.` : "");

/** JSON for a docs example: objects are indented, short arrays (the compact tuple form models write) stay on one line. */
function pretty(value: unknown, indent = ""): string {
  const flat = JSON.stringify(value);
  if (flat.length <= 88 - indent.length || value === null || typeof value !== "object") return flat;
  const next = indent + "  ";
  if (Array.isArray(value)) return "[\n" + value.map((v) => next + pretty(v, next)).join(",\n") + "\n" + indent + "]";
  return "{\n" + Object.entries(value).map(([k, v]) => next + JSON.stringify(k) + ": " + pretty(v, next)).join(",\n") + "\n" + indent + "}";
}
const example = (value: unknown) => (value ? fence("ui", pretty(value)) : "");

function entry(c: UiComponentDoc): string {
  return [
    `### ${c.name}`,
    c.use,
    `[Edit this example](/ui#component=${c.name})`,
    fence("txt", c.props + (c.container ? "  + children" : "")),
    also(c.aliases),
    example(EXAMPLES[c.name] ?? UI_EXAMPLES[c.name]),
  ].filter(Boolean).join("\n\n");
}

/** Grouped by the same branches the model opens, so the docs read in the order an answer is built. */
function components(): string {
  const byName = new Map(UI_COMPONENTS.map((c) => [c.name, c]));
  const seen = new Set<string>();
  const sections = UI_BRANCHES.map((b) => {
    const list = b.components.flatMap((n) => { const c = byName.get(n); return c && !seen.has(c.name) ? (seen.add(c.name), [c]) : []; });
    return list.length ? `## ${b.title}\n\n${b.when}\n\n` + list.map(entry).join("\n\n") : "";
  });
  const rest = UI_COMPONENTS.filter((c) => !seen.has(c.name));
  if (rest.length) sections.push("## More components\n\n" + rest.map(entry).join("\n\n"));
  return sections.filter(Boolean).join("\n\n");
}

/** The catalogue tree's branches: when each opens and what is inside. */
function branches(): string {
  return "| Branch | Opens for | Components |\n|---|---|---|\n" +
    UI_BRANCHES.map((b) => `| \`${b.id}\` | ${cell(b.when)} | ${b.components.map((c) => "`" + c + "`").join(" ")} |`).join("\n");
}

/** Ready-made compositions: what the model reaches for first. */
function recipes(): string {
  return UI_RECIPES.map((r) => [`## ${r.title}`, `${r.when} Uses: ${r.branches.join(", ")}.`, example(r.tree)].join("\n\n")).join("\n\n");
}

function layouts(): string {
  return UI_LAYOUTS.map((l) => [
    `## ${l.name}`,
    l.use,
    fence("txt", l.slots),
    also(l.aliases),
    example(LAYOUT_EXAMPLES[l.name]),
  ].filter(Boolean).join("\n\n")).join("\n\n");
}

function templates(): string {
  return "| Id | JSON the model sends | When to use it |\n|---|---|---|\n" +
    Object.entries(BUILTIN_TEMPLATES).map(([id, t]) => `| \`${id}\` | \`${cell(t.schema)}\` | ${cell(t.use)} |`).join("\n");
}

const SECTIONS: Record<string, () => string> = { components, layouts, templates, recipes, branches };

export function expandRefs(body: string): string {
  return body.replace(/<!-- ref:(\w+) -->/g, (all, name: string) => SECTIONS[name]?.() ?? all);
}
