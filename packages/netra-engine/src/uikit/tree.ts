/**
 * The catalogue as a tree an agent walks top-down, like a file system, instead of a wall of every component in every prompt.
 *
 *   /ui                     branches, each with WHEN to open it and the names inside
 *   /ui/<branch>            its components, one line each: signature and when to use it
 *   /ui/<branch>/<Name>     one component: signature, props, when, an example tuple
 *   /recipes                ready blocks (shadcn-style compositions in Netra's tokens) to copy, then mix and match
 *   /recipes/<name>         the recipe's tuple JSON
 *   /rules                  how to choose and compose (the first-layer judgement)
 *
 * Layer 1 (always in the prompt) is the core branch with full signatures plus the index of the rest. The director (or the keyword
 * fallback) opens the extra branches an answer needs, so the writer sees only those. Agents with tools call ui_ls / ui_read /
 * ui_search to go further. Same data everywhere: the prompt, the tools, the /ui gallery and the docs.
 */
import { UI_COMPONENTS, resolveUiType, type UiComponentDoc } from "./catalog.js";
import { UI_SIGNATURES, buildSignaturePrompt, type Signature } from "./signature.js";

export interface UiBranch { id: string; title: string; when: string; components: string[]; short?: string }

/** Core first: the handful of components that carry most great answers (a key number, a trend, a what-if, a flow, real rows). */
export const UI_BRANCHES: UiBranch[] = [
  { id: "core", title: "Core", when: "Always loaded. Numbers, trends, comparisons, processes, what-ifs, how-tos.", components: ["Stack", "Row", "Grid", "Split", "Card", "Section", "Heading", "Text", "Stat", "Chart", "Table", "Flowchart", "Form", "Slider", "Lab", "Steps", "Tabs", "List", "KeyValue", "Alert", "Badge", "Button"] },
  { id: "display", title: "Display", when: "Richer presentation: history, progress, people, pictures, code, FAQs, carousels, calendars, QR codes.", components: ["Timeline", "Progress", "Accordion", "Avatar", "Image", "Quote", "Code", "Kbd", "Icon", "Separator", "Empty", "Carousel", "Collapsible", "Tooltip", "HoverCard", "Calendar", "QRCode", "Skeleton", "Spinner"], short: "history, progress, FAQ, media, calendar, QR" },
  { id: "navigation", title: "Navigation", when: "App-like screens: settings lists, account rows, menus, breadcrumbs, pages, view toggles.", components: ["Item", "Menu", "Breadcrumb", "Pagination", "ToggleGroup", "ButtonGroup"], short: "settings rows, menus, pages" },
  { id: "forms", title: "Forms", when: "Collecting input on its own: sign-in, codes, choices, settings switches, dates.", components: ["Input", "Textarea", "Select", "RadioGroup", "Switch", "Checkbox", "InputOTP", "DatePicker"], short: "sign-in, codes, choices, switches" },
  { id: "overlays", title: "Overlays", when: "Detail behind a button: dialogs, side sheets, bottom drawers, popovers.", components: ["Dialog", "Sheet", "Drawer", "Popover"], short: "dialogs, sheets" },
  { id: "chat", title: "Chat", when: "Conversation screens: bubbles, files, a composer, suggested replies.", components: ["Message", "Attachment", "PromptInput", "Suggestions"], short: "bubbles, composer" },
  { id: "agent", title: "Agent", when: "Showing AI or engineering work: plans, tool calls, reasoning, sources, terminals, tests, files, errors, approvals, usage.", components: ["Task", "ChainOfThought", "Tool", "Reasoning", "Sources", "Citation", "Terminal", "TestResults", "FileTree", "StackTrace", "Confirmation", "Queue", "Checkpoint", "Context"], short: "tool calls, reasoning, sources, tests, files, errors" },
  { id: "custom", title: "Custom", when: "Last resort: markup no component can express (sandboxed).", components: ["Html"], short: "last resort" },
];

/** One short example per component, as the model should write it (tuples; a last {} sets anything by name). */
export const UI_EXAMPLES: Record<string, unknown> = {
  Stack: ["Stack",["Heading","Your itinerary"],["Text","Two stops along the coast."]],
  Row: ["Row",["Badge","Draft"],["Text","Updated just now"]],
  Section: ["Section","Shipments",["Stat","On time","98%"]],
  Lab: ["Lab", "Pendulum", "function draw(ctx,w,h,t,dt,v,s,lab){var g=9.81,a=v.amp*Math.PI/180*Math.cos(Math.sqrt(g/v.len)*t)*(v.drag?Math.exp(-0.2*t):1),ox=w/2,oy=h*0.1,r=Math.min(w,h)*0.75*v.len/3,x=ox+r*Math.sin(a),y=oy+r*Math.cos(a);lab.grid(28);lab.line(ox,oy,x,y,lab.c.muted,2);lab.dot(ox,oy,3,lab.c.muted);lab.dot(x,y,12,lab.c.primary);return {T:2*Math.PI*Math.sqrt(v.len/g),angle:a*180/Math.PI}}", [["len", "Length", "slider", [0.5, 3, 0.1], 1.5, "m"], ["amp", "Start angle", "slider", [5, 80, 1], 35, "°"], ["drag", "Air drag", "switch"]], [["T", "Period", "s"], ["angle", "Angle", "°"]], { eyebrow: "Physics lab", animate: true, caption: "Small-angle period: T = 2π√(L/g)." }],
  Separator: ["Separator","Earlier"],
  Heading: ["Heading","How a heart beats",{"eyebrow":"Anatomy"}],
  Text: ["Text","Two pumps work together to move blood."],
  Quote: ["Quote","Can I change the delivery date?","Customer feedback"],
  Kbd: ["Kbd",["Ctrl","K"]],
  Badge: ["Badge","Verified","good",{"icon":"circle-check"}],
  Avatar: ["Avatar","Mira Kapoor","Design"],
  Icon: ["Icon","heart-pulse",{"tone":"info","size":36}],
  Image: ["Image","data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 120'%3E%3Cpath fill='%23d7ecff' d='M0 0H320V120H0Z'/%3E%3Ccircle cx='225' cy='41' r='23' fill='%23ff9654'/%3E%3Cpath fill='%23284968' d='M0 85L86 25L216 110L320 52V120H0Z'/%3E%3C/svg%3E","Sun over blue mountain ridges"],
  Empty: ["Empty","No results","Try a shorter search.","search"],
  Button: ["Button","See an example","Show me an example",{"icon":"arrow-right"}],
  Html: ["Html","<button>Count 0</button>","button{padding:12px;border-radius:12px}","let count=0;document.querySelector('button').onclick=e=>e.currentTarget.textContent='Count '+(++count)"],
  Stat: ["Stat", "Monthly revenue", "$48.2k", 0.12, [31, 35, 40, 48]],
  Chart: ["Chart", "area", ["Jul", "Aug", "Sep", "Oct"], [["Revenue", [14, 16, 18, 21]]], { prefix: "$", unit: "k" }],
  Table: ["Table", ["Plan", { label: "MRR", format: "currency" }, "Status"], [["Pro", 32000, "Healthy"], ["Team", 12400, "At risk"]]],
  Flowchart: ["Flowchart", [["web", "Web app"], ["api", "API", "Auth and routing"], ["db", "Postgres"]], ["web>api", "api>db", "api~>web:events"], { dir: "down" }],
  Form: ["Form", [["amount", "Monthly saving", "slider", [50, 2000, 50], 400, "currency"], ["years", "Years", "slider", [1, 40], 15], ["rate", "Return %", "slider", [0, 12, 0.5], 6]], null, "Savings", [["You will have", "fv(rate/100/12, years*12, 0, amount)", "currency"], ["You put in", "amount*12*years", "currency"]], { expr: "fv(rate/100/12, t*12, 0, amount)", x: "t", from: 0, to: "years", label: "Balance" }],
  Slider: ["Slider", "Budget", 0, 5000, 1200, { format: "currency" }],
  Steps: ["Steps", [["Create a key", "In the dashboard", "done"], ["Add it to .env", "", "current"], ["Deploy"]]],
  Tabs: ["Tabs", [["Monthly", ["Stat", "Cost", "$12"]], ["Yearly", ["Stat", "Cost", "$120", { hint: "2 months free" }]]]],
  Card: ["Card", "Plan health", ["Grid", ["Stat", "MRR", "$48k", 0.12], ["Stat", "Churn", "2.1%", -0.3]]],
  Grid: ["Grid", ["Stat", "Users", "12.4k"], ["Stat", "Active", "8.1k"], ["Stat", "Paid", "1.9k"]],
  Split: ["Split", "60/40", ["Chart", "line", ["Q1", "Q2", "Q3"], [["Sales", [3, 5, 8]]]], ["List", ["Q3 beat plan by 12%", "EU grew fastest"]]],
  List: ["List", ["Free tier included", { text: "SSO", hint: "Team plan" }], { icon: "check" }],
  KeyValue: ["KeyValue", [["Region", "EU-West"], ["Uptime", "99.98%"]]],
  Alert: ["Alert", "Rates change weekly; check before you lock.", "warn", "Heads up"],
  Timeline: ["Timeline", [["2019", "Founded"], ["2022", "Series A", "$12M led by Index"], ["2026", "IPO"]]],
  Progress: ["Progress", "Emergency fund", 64, "good", "$6,400 of $10,000"],
  Accordion: ["Accordion", [["Is it free?", "Yes, up to 3 projects."], ["Can I cancel?", "Any time."]]],
  Code: ["Code", "npm i netra-engine", "sh"],
  Item: ["Item", "Payout threshold", "Pay out when the balance reaches $250", "wallet", "$250", "Change my payout threshold"],
  Menu: ["Menu", [["Overview", "layout-dashboard"], ["Payments", "credit-card", "3"], ["Settings", "settings"]], "Workspace"],
  Breadcrumb: ["Breadcrumb", ["Home", "Settings", "Payments"]],
  Pagination: ["Pagination", 3, 12],
  ToggleGroup: ["ToggleGroup", ["Day", "Week", "Month"], "Week"],
  ButtonGroup: ["ButtonGroup", ["Copy", "Edit", "Share"]],
  Input: ["Input", "Amount", "250", { prefix: "$", suffix: "USD" }],
  Select: ["Select", "Country", ["India", "Japan", "Germany"], "India"],
  RadioGroup: ["RadioGroup", "Plan", [["Starter", "Up to 3 projects"], ["Pro", "Unlimited"]], "Pro"],
  Switch: ["Switch", "Email receipts", "Send one after every payout", true],
  Checkbox: ["Checkbox", "I agree to the terms"],
  InputOTP: ["InputOTP", "Verification code", 6],
  DatePicker: ["DatePicker", "Start date", "2026-12-20"],
  Textarea: ["Textarea", "Notes", "Anything we should know?"],
  Dialog: ["Dialog", "Invite people", "Invite to workspace", "They get an email with a join link."],
  Sheet: ["Sheet", "Filters", "Filters", ["Switch", "Only open issues"]],
  Drawer: ["Drawer", "Details", "Order #4821", ["KeyValue", [["Status", "Shipped"], ["ETA", "Dec 18"]]]],
  Popover: ["Popover", "What is APR?", "The yearly cost of a loan including fees."],
  Carousel: ["Carousel", ["Card", "Starter", "For one project"], ["Card", "Pro", "Unlimited projects"]],
  Collapsible: ["Collapsible", "Show the maths", "Payment = P·r / (1 − (1+r)^−n)"],
  Tooltip: ["Tooltip", "APR", "Annual percentage rate, fees included."],
  HoverCard: ["HoverCard", "@ada", "Ada Lovelace", "First programmer", "Analytical Engine notes, 1843"],
  Calendar: ["Calendar", "2026-12", [{ date: "2026-12-15", label: "Payroll" }, { date: "2026-12-20", label: "Deadline", tone: "bad" }]],
  QRCode: ["QRCode", "https://example.com/pair?code=4821", "Scan to connect", "Opens the app on your phone"],
  Skeleton: ["Skeleton", "card", 3],
  Spinner: ["Spinner", "Generating…"],
  Message: ["Message", "assistant", "The 15-year term saves **$210k** in interest."],
  Attachment: ["Attachment", "loan-estimate.pdf", "284 KB"],
  PromptInput: ["PromptInput", "Ask a follow-up…", ["Compare terms", "Show the table"]],
  Suggestions: ["Suggestions", ["What if rates drop 1%?", "Show a 15-year term"]],
  Task: ["Task", "Ship the landing page", "running", [["Hero copy", "done"], ["Screenshots", "running"], ["SEO pass"]]],
  ChainOfThought: ["ChainOfThought", [["Read the question", "Wants a comparison"], ["Pulled 3 lenders' rates"], ["Built the calculator"]]],
  Tool: ["Tool", "search_web", "done", { q: "30-year mortgage rate" }, { top: "6.4%" }],
  Reasoning: ["Reasoning", "Compared 15 and 30 year terms first because the user asked about total interest.", 4],
  Sources: ["Sources", [["Freddie Mac weekly rates", "https://www.freddiemac.com/pmms"]]],
  Citation: ["Citation", 1, "https://www.freddiemac.com/pmms", "Freddie Mac"],
  Terminal: ["Terminal", ["$ npm test", "✓ 2856 passing (41s)"]],
  TestResults: ["TestResults", [["renders", "passed", "12ms"], { name: "zero rate", status: "failed", error: "expected 1000" }]],
  FileTree: ["FileTree", ["src/app.ts", "src/lib/db.ts", "README.md"]],
  StackTrace: ["StackTrace", "TypeError", "Cannot read properties of null", ["render (src/app.ts:12:4)"]],
  Confirmation: ["Confirmation", "Delete 3 deployments?", "This cannot be undone.", "Delete"],
  Queue: ["Queue", [["Generate jet engine", "done"], ["Generate bicycle", "running"], ["Generate heart"]]],
  Checkpoint: ["Checkpoint", "Before the refactor", "14:32"],
  Context: ["Context", 112400, 200000, "Context used"],
};

export interface UiRecipe { name: string; title: string; when: string; branches: string[]; tree: unknown }

/** Ready compositions. Copy one, swap in the real data, then mix: a recipe's parts combine freely with any other component. */
export const UI_RECIPES: UiRecipe[] = [
  { name: "kpi-dashboard", title: "KPI dashboard", when: "How a business or metric is doing.", branches: ["core"], tree: ["Stack", ["Grid", ["Stat", "Revenue", "$48.2k", 0.12, [31, 35, 40, 48]], ["Stat", "Active users", "8,120", 0.04, [70, 74, 77, 81]], ["Stat", "Churn", "2.1%", -0.3, [3, 2.8, 2.4, 2.1]]], ["Chart", "area", ["Jul", "Aug", "Sep", "Oct"], [["Revenue", [31, 35, 40, 48]]], { prefix: "$", unit: "k", title: "Revenue" }]] },
  { name: "live-calculator", title: "Live what-if calculator", when: "Any question with a number that depends on choices (loans, savings, pricing, dosage, speed).", branches: ["core"], tree: UI_EXAMPLES.Form },
  { name: "process-flow", title: "Process or architecture", when: "How parts connect or a pipeline runs; views light up a path.", branches: ["core"], tree: ["Flowchart", [["user", "User"], ["edge", "CDN"], ["api", "API"], ["db", "Database"], ["queue", "Queue"]], ["user>edge", "edge>api", "api>db", "api~>queue:jobs"], { views: [{ label: "Read path", on: ["user", "edge", "api", "db"] }, { label: "Background", on: ["api", "queue"] }] }] },
  { name: "compare", title: "Side-by-side comparison", when: "Two to four options with a verdict.", branches: ["core"], tree: ["Grid", ["Card", "15-year", { badge: "Saves $210k" }, ["Stat", "Monthly", "$4,290"], ["List", ["Less interest", "Higher payment"]]], ["Card", "30-year", ["Stat", "Monthly", "$3,250"], ["List", ["Lower payment", "Twice the interest"]]]] },
  { name: "settings-list", title: "Settings list", when: "Account or app settings, preferences, a profile page.", branches: ["navigation", "forms"], tree: ["Card", "Payments", ["Breadcrumb", ["Settings", "Payments"]], ["Item", "Payout account", "HDFC •••• 4821", "landmark", "", "Change payout account"], ["Item", "Payout threshold", "Pay out at $250", "wallet", "$250", "Change threshold"], ["Switch", "Email receipts", "After every payout", true], ["Switch", "Instant payouts", "1.5% fee"]] },
  { name: "payout-threshold", title: "Threshold or limit setter", when: "Choosing a limit, budget or goal with its effect shown live.", branches: ["core"], tree: ["Form", [{ name: "t", label: "Pay out when balance reaches", kind: "slider", min: 50, max: 1000, step: 25, value: 250, format: "currency" }, { name: "monthly", label: "Monthly earnings", kind: "number", value: 1800, prefix: "$" }], { label: "Save threshold", ask: "Set my payout threshold to {t}" }, "Payout threshold", [["Payouts a month", "monthly/t", "number"], ["Fees a month (at $0.25 each)", "monthly/t*0.25", "currency"]]] },
  { name: "savings-targets", title: "Goals and targets", when: "Progress toward several goals.", branches: ["core", "display"], tree: ["Card", "Savings targets", ["Progress", "Emergency fund", 64, "good", "$6,400 of $10,000"], ["Progress", "New laptop", 35, "info", "$700 of $2,000"], ["Progress", "Trip to Japan", 12, "warn", "$480 of $4,000"]] },
  { name: "holdings-list", title: "List with mini trends", when: "Holdings, accounts, products or people, each with a value and its recent trend.", branches: ["navigation"], tree: ["Card", "Dividend income", ["Item", { title: "Apple", description: "AAPL · quarterly", icon: "apple", meta: "$212", trend: [180, 190, 195, 205, 212] }], ["Item", { title: "Microsoft", description: "MSFT · quarterly", icon: "square", meta: "$188", trend: [150, 160, 170, 180, 188] }]] },
  { name: "qr-connect", title: "Connect a device", when: "Pairing a phone or device, sharing a link, two-step sign-in.", branches: ["display", "forms"], tree: ["Split", "50/50", ["QRCode", "https://example.com/pair?c=4821", "Scan with your phone"], ["Stack", ["Steps", [["Open the camera"], ["Scan the code"], ["Enter the 6-digit code"]]], ["InputOTP", "Code", 6]]] },
  { name: "account-access", title: "Access and roles", when: "Who can do what: roles, permissions, sharing.", branches: ["forms", "navigation"], tree: ["Card", "Account access", ["RadioGroup", "Role", [["Viewer", "Can see reports"], ["Editor", "Can change settings"], ["Owner", "Full control and billing"]], "Editor"], ["Switch", "Require two-step sign-in", "", true]] },
  { name: "agent-run", title: "What the agent did", when: "Explaining an AI or automation run: plan, tools, sources, result.", branches: ["agent"], tree: ["Stack", ["ChainOfThought", [["Read the question"], ["Searched 3 sources"], ["Built the answer"]]], ["Tool", "search_web", "done", { q: "..." }, { results: 8 }], ["Sources", [["Source title", "https://example.com"]]]] },
  { name: "chat-composer", title: "Chat screen", when: "Designing or showing a conversation UI.", branches: ["chat"], tree: ["Stack", ["Message", "user", "Compare the two loans?"], ["Message", "assistant", "The 15-year saves **$210k**."], ["PromptInput", "Ask a follow-up…"]] },
];

const SIG = new Map(UI_SIGNATURES.map((sg) => [sg.name, sg]));
const DOC = new Map(UI_COMPONENTS.map((c) => [c.name, c]));
const branchOf = (name: string) => UI_BRANCHES.find((b) => b.components.includes(name));
const sigLine = (name: string) => { const sg = SIG.get(name); return sg ? buildSignaturePrompt([sg]).split("\n").pop()! : name; };
const lower = (x: string) => x.toLowerCase();

/** List a path. Directories return their entries with one line each; a component or recipe path returns its summary. */
export function uiLs(path = "/"): string {
  const p = "/" + path.replace(/^\/+|\/+$/g, "");
  if (p === "/") return ["/ui        components, by branch (open the branch the answer needs)", "/recipes   ready blocks to copy, then mix and match", "/rules     how to choose and compose"].join("\n");
  if (p === "/ui") return UI_BRANCHES.map((b) => `/ui/${b.id}  ${b.when}\n  ${b.components.join(" ")}`).join("\n");
  if (p === "/recipes") return UI_RECIPES.map((r) => `/recipes/${r.name}  ${r.title}: ${r.when}`).join("\n");
  if (p === "/rules") return "/rules/choose   which component for which job\n/rules/compose  layout, hierarchy and balance";
  const m = /^\/ui\/([a-z]+)$/.exec(p);
  const b = m && UI_BRANCHES.find((x) => x.id === m[1]);
  if (b) return b.components.map((c) => `${sigLine(c)}  ${DOC.get(c)?.use ?? ""}`).join("\n");
  return uiRead(path);
}

/** Read one component, recipe or rule: everything needed to write it correctly. */
export function uiRead(path: string): string {
  const p = "/" + path.replace(/^\/+|\/+$/g, "");
  const rule = /^\/rules\/(choose|compose)$/.exec(p);
  if (rule) return rule[1] === "choose" ? CHOOSE_RULE : COMPOSE_RULE;
  const rec = /^\/recipes\/([\w-]+)$/.exec(p);
  if (rec) { const r = UI_RECIPES.find((x) => x.name === rec[1]); return r ? `${r.title}. When: ${r.when}\n${JSON.stringify(r.tree)}` : `No recipe ${rec[1]}. ${uiLs("/recipes")}`; }
  const last = p.split("/").pop() ?? "";
  const name = resolveUiType(last) ?? "";
  const doc = DOC.get(name);
  if (!doc) return `Nothing at ${p}. Try ${uiSearch(last).split("\n")[0] ?? "/ui"}`;
  const ex = UI_EXAMPLES[name];
  return [`${sigLine(name)}${doc.container ? "  (takes children)" : ""}`, `When: ${doc.use}`, `Props: ${doc.props}`, doc.aliases?.length ? `Also written as: ${doc.aliases.join(", ")}` : "", ex ? `Example: ${JSON.stringify(ex)}` : "", `Branch: /ui/${branchOf(name)?.id ?? "core"}`].filter(Boolean).join("\n");
}

/** Find components and recipes for a need in plain words ("monthly payment", "sign in code", "tool call"). Best first. */
export function uiSearch(query: string, limit = 8): string {
  if (!query.trim()) return uiLs("/ui");
  return searchUiCatalog(query, limit).map(h => h.path + "  " + h.use).join("\n") || `No match. ${uiLs("/ui")}`;
}

const hints: Record<string,string> = {
  Flowchart:"flow chart graph diagram pipeline process decision tree architecture workflow routes delivery system design",
  Table:"spreadsheet sort filter records rows data grid",
  Sheet:"side panel sidebar detail settings",
  Tabs:"alternate views tabbed pages switch panels",
  Html:"custom html css javascript iframe sandbox widget",
  Chart:"time series trends plot graph line bars statistics",
};
const entries = [
  ...UI_COMPONENTS.map(c=>({name:c.name, path:`/ui/${branchOf(c.name)?.id ?? "core"}/${c.name}`,use:c.use,terms:[c.name,...c.aliases??[],hints[c.name]??""]})),
  ...UI_RECIPES.map(r=>({name:r.name,path:"/recipes/"+r.name,use:r.title+": "+r.when,terms:[r.name,r.title]})),
].map(e=>({...e,tokens:new Set(lower(e.terms.join(" ")).split(/[^a-z0-9]+/)),keys:lower(e.terms.join(" ")),detail:lower(e.use)}));

/** Stable, bounded ranking shared by the gallery and both MCP transports. */
export function searchUiCatalog(query:string,limit=8,branch?:string) {
  const words = [...new Set(lower(query.slice(0,200)).split(/[^a-z0-9]+/).filter(w=>w.length>1 && !["the","for","and","to","show","me","of","with"].includes(w)))];
  if (!words.length) return [];
  const compact=words.join("");
  return entries.flatMap(e=>{
    if(branch && !e.path.startsWith("/ui/"+branch+"/"))return [];
    const score=words.reduce((n,w)=>n+(e.tokens.has(w)?6:e.keys.includes(w)?3:e.detail.includes(w)?1:0),0)
      + (compact===lower(e.name)?50:0);
    return score ? [{name:e.name,path:e.path,use:e.use,score}] : [];
  }).sort((a,b)=>b.score-a.score).slice(0,Math.max(0,Math.min(100,limit)));
}

/** Extra branches a question needs, from its words (the director's fallback; the director may name them itself). */
export function pickUiBranches(query: string): string[] {
  const q = lower(query), out = new Set<string>();
  const on = (id: string, re: RegExp) => { if (re.test(q)) out.add(id); };
  on("navigation", /\b(settings?|menu|sidebar|nav(igation)?|breadcrumbs?|pagination|pages?|account|profile|dashboard|admin|app screen|list of)\b/);
  on("forms", /\b(sign[\s-]?(in|up)|log[\s-]?in|form|survey|input|otp|verification|verify|code|password|checkout|onboarding|preferences|toggle|switch|choose|pick|select)\b/);
  on("overlays", /\b(dialog|modal|popup|pop[\s-]?over|sheet|drawer|lightbox)\b/);
  on("chat", /\b(chat|message|conversation|composer|inbox|reply|bubble)\b/);
  on("agent", /\b(agent|tool[\s-]?calls?|reasoning|chain of thought|sources|citations?|terminal|shell|command line|tests?|test results|stack ?trace|traceback|error log|file tree|repo|directory|deploy|ci|pipeline run|tokens?|context window|queue)\b/);
  on("display", /\b(timeline|history|roadmap|progress|goals?|faq|carousel|gallery|slides|calendar|schedule|dates?|qr|scan|avatar|team|people|code|snippet|image|photo)\b/);
  return [...out];
}

/** The branch ids a model may name. */
export const UI_BRANCH_IDS = UI_BRANCHES.map((b) => b.id);

const CHOOSE_RULE = `PICK BY JOB (one main visual)
- Stat for key numbers, Grid for 2-4 peers. Chart: line/area over time, donut for 2-5 shares, hbar for long labels, bar for categories.
- What if: a live calculator (Form + sliders + results, optional chart).
- Anything that moves or responds (physics, maths, algorithms): Lab. Write only draw() (setup/on if needed) in w,h units with lab.c colours; controls arrive as v.name; return readouts.
- Top-down Flowchart for connections or decisions. Use views to trace a path, look:"sketch" for a whiteboard. Label branches, keep icons and tones consistent.
- Rows: Table. How-to: Steps. Alternatives: Tabs. Extra context: Sheet. Short details: Accordion.`;

const COMPOSE_RULE = `COMPOSE: lead with the verdict or key number, detail behind Tabs/Accordion; at most 3 per row. Any component hosts children and actions (a Button under a Step, "actions":["Retry"] on a Card). Real values only; empty slots are dropped.`;

/**
 * The layered catalogue for a prompt: the core branch with full signatures, the extra branches asked for (full signatures), then
 * the index of the rest (names only; write them as {"type":"Name",...props} or open them with ui_read when tools are on).
 */
export function buildUiTreePrompt(options: { branches?: readonly string[]; tools?: boolean } = {}): string {
  const open = new Set(["core", ...(options.branches ?? []).filter((b) => UI_BRANCH_IDS.includes(b))]);
  const sigs: Signature[] = [];
  for (const b of UI_BRANCHES) if (open.has(b.id)) for (const c of b.components) { const sg = SIG.get(c); if (sg) sigs.push(sg); }
  const closed = UI_BRANCHES.filter((b) => !open.has(b.id) && b.id !== "custom");
  const index = closed.length ? `\nMORE (${options.tools ? "ui_read('/ui/<branch>/<Name>') for a signature" : 'write as {"type":"Name",...props}'}): ${closed.map((b) => `${b.short ?? b.id} = ${b.components.join(" ")}`).join("; ")}` : "";
  const recipes = `\nRECIPES to mix: ${UI_RECIPES.filter((r) => r.branches.every((x) => open.has(x))).map((r) => r.name).join(", ")}${options.tools ? " (ui_read('/recipes/<name>'))" : ""}`;
  return `${CHOOSE_RULE}\n\n${buildSignaturePrompt(sigs)}${index}${recipes}\n${COMPOSE_RULE}`;
}

/**
 * A complete system prompt for apps that only want generated UI, with no prose answer around it: the model replies with one
 * `<netra-ui use="ui">` block holding a compact tuple tree. Netra's counterpart to a component library's own prompt
 * (OpenUI's `library.prompt()`). Pass `branches` to trim the catalogue; every branch except custom HTML is open by default.
 */
export function buildUiOnlyPrompt(options: { branches?: readonly string[] } = {}): string {
  const branches = (options.branches ?? UI_BRANCH_IDS).filter((b) => b !== "custom");
  return `You build the interface the user asks for out of Netra components.

OUTPUT: exactly one block and nothing else. No prose, no Markdown fences:
<netra-ui use="ui">["Stack", ...components]</netra-ui>
Write every component as a compact tuple: ["Name", arg1, arg2, ...children], arguments in the signature order below. Skip an optional argument with null, or end a tuple with an object that sets arguments by name: ["Input","Email","you@example.com",{"kind":"email","rules":["required"]}].
Form controls also take "name" and "rules" (required, email, url, minLength:n, maxLength:n) by name.
Use the components the user names, mapped to the closest one here. Fill them with realistic sample data. Never write HTML, CSS or scripts.

${buildUiTreePrompt({ branches })}`;
}

// ---------------------------------------------------------------- tools (MCP / function calling)

const str = (description: string) => ({ type: "string", description, maxLength: 200 });
/** Catalogue retrieval tools: list a branch, read a component or recipe, search by need. Stateless and safe to cache. */
export const uiCatalogTools = [
  { name: "ui_ls", description: "List the UI catalogue like a file system. '/' shows the roots, '/ui' the branches with when to open each, '/ui/<branch>' its components with signatures, '/recipes' ready blocks.", inputSchema: { type: "object", properties: { path: str("A path such as /ui, /ui/agent or /recipes") }, additionalProperties: false } },
  { name: "ui_read", description: "Read one component (/ui/<branch>/<Name>), recipe (/recipes/<name>) or rule (/rules/choose). Returns the signature, when to use it and an example tuple to copy.", inputSchema: { type: "object", properties: { path: str("A component, recipe or rule path") }, required: ["path"], additionalProperties: false } },
  { name: "ui_search", description: "Find components and recipes for a need in plain words, best first (e.g. 'monthly loan payment', 'sign in code', 'show a tool call').", inputSchema: { type: "object", properties: { query: str("What the UI should do") }, required: ["query"], additionalProperties: false } },
] as const;

/** Run a catalogue tool by name. Unknown names and bad arguments return an error string, never throw. */
export function callUiCatalogTool(name: string, args: Record<string, unknown> = {}): string {
  const path = typeof args.path === "string" ? args.path.slice(0, 200) : "/";
  if (name === "ui_ls") return uiLs(path);
  if (name === "ui_read") return uiRead(path);
  if (name === "ui_search") return uiSearch(typeof args.query === "string" ? args.query.slice(0, 200) : "");
  return `Unknown tool ${JSON.stringify(String(name).slice(0, 40))}. Tools: ui_ls, ui_read, ui_search`;
}

export type { UiComponentDoc };
