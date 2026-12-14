import { EXTRA_COMPONENTS } from "./extraCatalog.js";

/**
 * The Netra UI catalogue: every component a model may compose, with its props, in one machine-readable list. The same list drives
 * the prompt (what the model is told), the normaliser (names and aliases a model actually writes) and the docs.
 *
 * A UI is a JSON tree. Each node is `{ "type": "Card", ...props, "children": [...] }`; a bare string is a Text node; an array is a
 * Stack. Props may also sit under `props`. Unknown types are mapped to the closest known one, never dropped silently.
 */

export interface UiComponentDoc {
  /** Canonical name. */
  name: string;
  /** Group in the catalogue. */
  group: "layout" | "text" | "display" | "data" | "interactive" | "diagram" | "custom";
  /** Props in prompt shorthand: `name?` optional, `a|b` enum. */
  props: string;
  /** When to use it. */
  use: string;
  /** Other names models write for it. */
  aliases?: string[];
  /** Takes `children`. */
  container?: boolean;
}

export const UI_COMPONENTS: UiComponentDoc[] = [
  { name: "Stack", group: "layout", container: true, props: '{gap?:"xs|sm|md|lg|xl", align?:"start|center|end|stretch"}', use: "Vertical flow of children.", aliases: ["VStack", "Column", "Container", "Box", "Div", "View", "Fragment"] },
  { name: "Row", group: "layout", container: true, props: '{gap?, align?, justify?:"start|center|end|between", wrap?:true}', use: "Children side by side; wraps on small screens.", aliases: ["HStack", "Inline", "Flex", "Toolbar"] },
  { name: "Grid", group: "layout", container: true, props: '{cols?:1-6, min?:180, gap?}', use: "Responsive columns (children may set span:1-4, rowSpan:1-2; collapses on phones).", aliases: ["Columns", "Masonry"] },
  { name: "Split", group: "layout", container: true, props: '{ratio?:"50/50|60/40|40/60|70/30|30/70", gap?, left?, right?}', use: "Two-pane left/right placement with controlled ratio; stacks on phones.", aliases: ["TwoColumn", "SideBySide", "LeftRight", "SidebarLayout", "MasterDetail", "TwoPane"] },
  { name: "Card", group: "layout", container: true, props: '{title?, description?, icon?, badge?, tone?, footer?}', use: "A bordered surface grouping related content.", aliases: ["Panel", "Tile", "Surface"] },
  { name: "Section", group: "layout", container: true, props: '{title, description?, eyebrow?}', use: "A titled region without a border.", aliases: ["Group", "Region"] },
  { name: "Separator", group: "layout", props: '{label?}', use: "A divider line, optionally labelled.", aliases: ["Divider", "Hr", "Rule"] },

  { name: "Heading", group: "text", props: '{text, level?:1-4, eyebrow?}', use: "A title.", aliases: ["Title", "H1", "H2", "H3", "H4", "Header"] },
  { name: "Text", group: "text", props: '{text, tone?:"default|muted", size?:"sm|md|lg"}', use: "A paragraph. Supports **bold**, *italic*, `code` and [links](https://...).", aliases: ["Paragraph", "P", "Body", "Label", "Span", "Markdown", "Lead"] },
  { name: "Code", group: "text", props: '{code, lang?, title?}', use: "A block of code or terminal output.", aliases: ["CodeBlock", "Pre", "Snippet"] },
  { name: "Quote", group: "text", props: '{text, cite?}', use: "A quotation.", aliases: ["Blockquote", "Testimonial"] },
  { name: "Kbd", group: "text", props: '{keys:["Ctrl","K"]}', use: "Keyboard shortcut.", aliases: ["Shortcut", "Key"] },

  { name: "Badge", group: "display", props: '{text, tone?, variant?:"soft|outline|solid", icon?}', use: "A short status or tag.", aliases: ["Tag", "Chip", "Pill", "Status"] },
  { name: "Alert", group: "display", props: '{title?, text, tone?:"info|good|warn|bad", icon?}', use: "A callout, tip or warning.", aliases: ["Callout", "Banner", "Notice", "Note", "Tip", "Warning"] },
  { name: "Stat", group: "display", props: '{label, value, delta?:0.12|"+12%", direction?:"up|down", invert?, hint?, icon?, trend?:[numbers], edgeFade?}', use: "A key number with change and sparkline.", aliases: ["Metric", "KPI", "Number", "StatCard", "Kpi"] },
  { name: "Progress", group: "display", props: '{label?, value:0-100, tone?, hint?}', use: "A progress or share bar.", aliases: ["ProgressBar", "Meter", "Bar"] },
  { name: "Avatar", group: "display", props: '{name, src?, size?:"sm|md|lg", hint?}', use: "A person or entity with initials.", aliases: ["User", "Person", "Profile"] },
  { name: "Icon", group: "display", props: '{name, tone?, size?:16-48}', use: "A Lucide icon (any name).", aliases: ["Glyph"] },
  { name: "Image", group: "display", props: '{src, alt, caption?, ratio?:"16/9", edgeFade?}', use: "A picture with caption.", aliases: ["Img", "Picture", "Photo", "Figure"] },
  { name: "List", group: "display", props: '{items:["text" | {text, icon?, hint?}], ordered?, icon?}', use: "Bullets, checklists, numbered lists.", aliases: ["Ul", "Ol", "Bullets", "Checklist", "BulletList"] },
  { name: "KeyValue", group: "display", props: '{items:[{key, value, icon?}]}', use: "Specs, properties, a fact sheet.", aliases: ["DescriptionList", "Dl", "Properties", "Specs", "FactSheet"] },
  { name: "Timeline", group: "display", props: '{items:[{when, title, text?, tone?}]}', use: "History, roadmap, milestones.", aliases: ["History", "Roadmap", "Events"] },
  { name: "Steps", group: "display", props: '{items:[{title, text?, status?:"done|current|todo"}]}', use: "Ordered steps with progress.", aliases: ["Stepper", "Procedure", "HowTo", "Wizard"] },
  { name: "Empty", group: "display", props: '{title, text?, icon?}', use: "An empty or placeholder state.", aliases: ["EmptyState", "Placeholder"] },

  { name: "Table", group: "data", props: '{columns:["Name",{key,label,align?,format?:"text|number|currency|percent|date|badge",tones?:{"Paid":"good","Late":"bad"},signed?:true}], rows:[[...]|{...}], caption?, sortable?:true, search?:true, pageSize?:10, currency?:"USD"}', use: "Tabular data: sortable headers, search, pages, aligned numbers, status badges.", aliases: ["DataTable", "Sheet", "Spreadsheet", "Tabular"] },
  { name: "Chart", group: "data", props: '{kind:"bar|line|area|pie|donut|scatter|hbar|stacked", labels?:[...], series?:[{name, values:[...]}], data?:[{label,value}|{x,y}], title?, unit?, prefix?, caption?, height?}', use: "Charts drawn as crisp SVG with axes, legend and hover values.", aliases: ["Graph", "Plot", "BarChart", "LineChart", "PieChart", "AreaChart", "DonutChart", "Visualization"] },

  { name: "Button", group: "interactive", props: '{label, ask?, href?, variant?:"primary|secondary|tertiary|outline|ghost|soft|danger", icon?}', use: "`ask` sends a follow-up question; `href` opens a link.", aliases: ["Btn", "Link", "Action", "CTA"] },
  { name: "Accordion", group: "interactive", props: '{items:[{title, text?|children?, open?}], multiple?:false}', use: "Collapsible sections: FAQs, details on demand.", aliases: ["FAQ", "Expander", "FAQs"] },
  { name: "Tabs", group: "interactive", props: '{tabs:[{label, icon?, children}]}', use: "Alternative views of one subject.", aliases: ["Tabset", "TabView"] },
  { name: "Form", group: "interactive", props: '{title?, fields:[{name, label, kind?:"text|number|select|radio|slider|switch|checkbox|textarea|otp|date", options?, min?, max?, step?, value?, prefix?, suffix?, format?:"currency|percent|compact"}], results?:[{name?, label, expr:"p*r/12", format?, prefix?, suffix?}], chart?:{expr, x:"t", from:0, to:"years", label?}, submit?:{label, ask:"Text with {name} placeholders"}}', use: "Collect a few values. With results it is a LIVE calculator: moving a slider recomputes every result and redraws the chart instantly (formulas: + - * / ^ %, min max round pmt(rate,n,p) fv(rate,n,p,deposit) if(cond,a,b)).", aliases: ["Inputs", "Calculator", "Configurator", "Survey", "Estimator", "Simulator"] },

  { name: "Flowchart", group: "diagram", props: '{title?, dir?:"down", nodes:[{id, title, text?, eyebrow?, icon?, tone?, chips?:[..], size?:"auto|wide|full", rank?}], edges:[{from,to,label?,style?:"solid|dashed"} | "a>b" | "a~>b:label"], views?:[{label, on:[ids], stats?:[{label,value}], note?}], look?:"clean|sketch", caption?}', use: "Show a process from top to bottom. Select a path to trace a decision, or edit a step in place.", aliases: ["Diagram", "Flow", "Architecture", "OrgChart", "Hierarchy"] },

  { name: "Slider", group: "interactive", props: '{label, min, max, value?, step?, format?, prefix?, suffix?, ask?}', use: "One value on a track; put several in a Form with results for a live calculator.", aliases: ["Range", "RangeSlider"] },
  { name: "Select", group: "interactive", props: '{label, options:[..], value?, ask?}', use: "Pick one from a list.", aliases: ["Dropdown", "NativeSelect", "Combobox", "Picker"] },
  { name: "Input", group: "interactive", props: '{label, placeholder?, value?, prefix?, suffix?, ask?}', use: "One line of text.", aliases: ["TextInput", "TextField", "Field", "InputGroup"] },
  { name: "Textarea", group: "interactive", props: '{label, placeholder?, ask?}', use: "Longer text.", aliases: ["TextArea"] },
  { name: "Switch", group: "interactive", props: '{label, hint?, value?:true}', use: "An on/off setting with its explanation.", aliases: ["ToggleSwitch"] },
  { name: "Checkbox", group: "interactive", props: '{label, value?:true}', use: "Agree or include one thing." },
  { name: "RadioGroup", group: "interactive", props: '{label, options:[label|{label,hint}], value?}', use: "Pick one of a few options shown at once (plans, delivery speeds).", aliases: ["Radio", "RadioCards", "ChoiceCards"] },
  { name: "InputOTP", group: "interactive", props: '{label, length?:6}', use: "A one-time code.", aliases: ["OTP", "Pin", "VerificationCode"] },
  { name: "DatePicker", group: "interactive", props: '{label, value?:"2026-12-20"}', use: "Pick a date.", aliases: ["DateInput"] },
  ...EXTRA_COMPONENTS,

  { name: "Lab", group: "interactive", container: true, props: '{title, eyebrow?, description?, status?, animate?:true, aspect?:"16:10", edgeFade?, controls?:[[name,label,kind:slider|switch|choice|select|number|color|button,options|[min,max,step]?,value?,unit?]], readouts?:[[key,label,unit?,tone?]], code:"function setup(v,s,lab){} function draw(ctx,w,h,t,dt,v,s,lab){ ...; return {key:value} } var on={name:function(v,s,lab){}}", caption?}', use: "A live canvas card for simulations, physics, maths, algorithms and anything that moves or reacts to input. The kit draws the card, sizes the canvas to any width and gives draw() every control as v.name; draw returns readout values. Kit controls (Slider, Switch, Select, Button) written as children become its controls.", aliases: ["Canvas", "Simulation", "Simulator", "Sim", "Playground", "Explorable", "Visualizer", "Visualiser"] },
  { name: "Html", group: "custom", props: '{html, css?, js?, title?}', use: "A sandboxed HTML widget with CSS and optional JavaScript when built-ins cannot express the interaction.", aliases: ["Custom", "Raw", "Element", "Embed", "CustomElement"] },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const INDEX = new Map<string, string>();
// names first, so a component's own name always beats another component's alias
for (const c of UI_COMPONENTS) INDEX.set(norm(c.name), c.name);
for (const c of UI_COMPONENTS) for (const a of c.aliases ?? []) if (!INDEX.has(norm(a))) INDEX.set(norm(a), c.name);

/** Canonical component name for whatever a model wrote (`data-table`, `BarChart`, `h2`...), or undefined. */
export function resolveUiType(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const n = norm(raw.replace(/^(ui|nx|shadcn)[:.\-_]/i, ""));
  return INDEX.get(n) ?? INDEX.get(n.replace(/s$/, "")) ?? undefined;
}

/** The catalogue as prompt lines (one per component). */
export function buildUiCatalogPrompt(groups?: UiComponentDoc["group"][], compact = false): string {
  const list = UI_COMPONENTS.filter((c) => !groups || groups.includes(c.group));
  if (!compact) return list.map((c) => `- ${c.name}${c.container ? "(children)" : ""} ${c.props}: ${c.use}`).join("\n");
  // Compact: one line per group, names with props only (the names are the familiar ones, so the "use" text is left to the docs).
  const byGroup = new Map<string, string[]>();
  for (const c of list) byGroup.set(c.group, [...(byGroup.get(c.group) ?? []), `${c.name}${c.container ? "*" : ""}${c.props === "{}" ? "" : c.props.replace(/\s+/g, "")}`]);
  return [...byGroup].map(([g, items]) => `${g}: ${items.join(" ")}`).join("\n") + "\n(* takes children)";
}
