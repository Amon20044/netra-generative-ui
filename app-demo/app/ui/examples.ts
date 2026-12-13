/** Live examples for the Netra UI catalogue page. Each is exactly the JSON a model writes in a `use="ui"` block. */
export interface UiExample {
  id: string;
  title: string;
  text: string;
  kind: "predefined" | "spatial" | "custom";
  spec: unknown;
}

export const EXAMPLES: UiExample[] = [
  {
    id: "calculator",
    kind: "predefined",
    title: "Live calculator: drag a slider, every number and the curve follow",
    text: "A Form with results and a chart is a live calculator. The formulas run in a safe evaluator (arithmetic and finance helpers only), on the server for the first paint and in the browser as the reader drags. No script from the model.",
    spec: ["Form", [["price", "Home price", "slider", [100000, 1500000, 10000], 650000, "currency"], ["down", "Down payment %", "slider", [0, 50, 1], 20], ["rate", "Interest rate %", "slider", [2, 10, 0.1], 6.4], ["years", "Term (years)", "radio", ["15", "20", "30"], "30"]], { label: "Ask about this", ask: "Explain my mortgage: {price} home, {down}% down, {rate}% for {years} years" }, "Mortgage", [["Monthly payment", "pmt(rate/100/12, years*12, price*(1-down/100))", "currency"], ["Total interest", "pmt(rate/100/12, years*12, price*(1-down/100))*years*12 - price*(1-down/100)", "currency"], ["Loan", "price*(1-down/100)", "currency"]], { expr: "price*(1-down/100)*((1+rate/1200)^(years*12)-(1+rate/1200)^(t*12))/((1+rate/1200)^(years*12)-1)", x: "t", from: 0, to: "years", label: "Balance left", format: "compact", prefix: "$" }],
  },
  {
    id: "spatial",
    kind: "spatial",
    title: "Spatial layouts: TopSplit, Split and Bento",
    text: "Place reusable components into asymmetric regions without writing CSS. Bento spans columns cleanly on desktop and stacks automatically on phones.",
    spec: {
      type: "Bento",
      cols: 3,
      gap: "md",
      cells: [
        {
          area: "wide",
          title: "Regional latency (ms)",
          description: "Spans 2 of 3 columns via area: wide",
          child: {
            type: "Chart",
            kind: "line",
            labels: ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"],
            series: [
              { name: "us-east", values: [28, 25, 31, 34, 29, 26] },
              { name: "eu-west", values: [36, 34, 41, 45, 38, 35] },
            ],
            unit: "ms",
          },
        },
        {
          span: 1,
          title: "Cluster health",
          badge: { text: "Nominal", tone: "good" },
          children: [
            { type: "Stat", label: "Uptime", value: "99.98%", delta: 0.004, icon: "activity" },
            { type: "Progress", label: "Cache hit rate", value: 94, tone: "good" },
            { type: "Progress", label: "CPU headroom", value: 78 },
          ],
        },
        {
          span: 1,
          title: "Release checklist",
          child: {
            type: "Steps",
            items: [
              { title: "Schema validated", status: "done" },
              { title: "Canary at 25%", status: "current" },
              { title: "Global rollout", status: "todo" },
            ],
          },
        },
        {
          area: "wide",
          title: "Active deployments",
          child: {
            type: "Table",
            columns: ["Service", "Region", { key: "p95", label: "p95" }, "Status"],
            rows: [
              ["Edge Router", "global", "18ms", "Healthy"],
              ["Billing API", "eu-west-1", "36ms", "Healthy"],
              ["Search Index", "us-east-1", "31ms", "Healthy"],
            ],
          },
        },
      ],
    },
  },
  {
    id: "dashboard",
    kind: "predefined",
    title: "A dashboard in one block",
    text: "Key numbers first, then the trend, then sortable rows. Three stats share a row on desktop while the chart and table align cleanly below.",
    spec: {
      type: "Stack",
      children: [
        {
          type: "Grid",
          children: [
            { type: "Stat", label: "Revenue", value: "₹48L", delta: 0.12, trend: [31, 35, 33, 40, 44, 48], icon: "indian-rupee" },
            { type: "Stat", label: "Expenses", value: "₹31L", delta: 0.04, invert: true, trend: [28, 29, 31, 30, 30, 31], icon: "receipt" },
            { type: "Stat", label: "Operating profit", value: "₹17L", delta: 0.27, trend: [3, 6, 2, 10, 14, 17], icon: "trending-up" },
          ],
        },
        {
          type: "Chart",
          kind: "area",
          title: "Revenue vs expenses",
          labels: ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
          series: [
            { name: "Revenue", values: [31, 35, 33, 40, 44, 48] },
            { name: "Expenses", values: [28, 29, 31, 30, 30, 31] },
          ],
          prefix: "₹",
          unit: "L",
        },
        {
          type: "Table",
          title: "Accounts to watch",
          columns: [
            "Account",
            { key: "mrr", label: "MRR", format: "currency" },
            { key: "growth", label: "Growth", format: "percent" },
            "Status",
          ],
          currency: "INR",
          rows: [
            ["Northwind", 182000, 0.18, "Healthy"],
            ["Acme Retail", 94000, -0.06, "At risk"],
            ["Globex", 61000, 0.02, "Pending"],
            ["Initech", 240000, 0.31, "Healthy"],
            ["Umbrella", 38000, -0.21, "Critical"],
            ["Hooli", 129000, 0.09, "Healthy"],
            ["Stark Labs", 77000, 0.04, "Pending"],
            ["Wayne Co", 212000, 0.12, "Healthy"],
            ["Tyrell", 54000, -0.11, "At risk"],
            ["Soylent", 33000, 0.01, "Pending"],
            ["Cyberdyne", 158000, 0.22, "Healthy"],
            ["Wonka", 47000, -0.02, "Pending"],
          ],
        },
      ],
    },
  },
  {
    id: "hierarchy",
    kind: "predefined",
    title: "An agent hierarchy",
    text: "Levels, teams with their workers, a shared bus across the width, and a dashed side route that skips the middle.",
    spec: {
      type: "Flowchart",
      title: "Netra agent architecture",
      nodes: [
        { id: "user", title: "User", text: "Prompt · Interaction · Feedback" },
        { id: "manager", eyebrow: "Level 0", title: "Manager Agent", text: "Intent · Planning · Delegation · Budgets", tone: "primary" },
        { id: "know", eyebrow: "Level 1", title: "Knowledge", text: "Research team" },
        { id: "pres", eyebrow: "Level 1", title: "Presentation", text: "Design team" },
        { id: "exec", eyebrow: "Level 1", title: "Execution", text: "Tools team" },
        { id: "kw", eyebrow: "Level 2 · Workers", title: "", chips: ["Search", "Analysis", "Verification"] },
        { id: "pw", eyebrow: "Level 2 · Workers", title: "", chips: ["Text & 2D", "3D & Media", "UI generation"] },
        { id: "ew", eyebrow: "Level 2 · Workers", title: "", chips: ["API tools", "Browser", "Code execution"] },
        { id: "bus", title: "Event bus + shared artifact state", text: "Results · Progress · Patches · Errors · Validation", tone: "info", size: "full" },
        { id: "orch", title: "UI Orchestrator", text: "Prioritize · Compose · Validate · Stream", tone: "primary", size: "wide" },
        { id: "render", title: "Netra Renderer", text: "Text · Charts · Forms · Interactive UI · 3D", size: "full" },
      ],
      edges: [
        "user>manager",
        "manager>know",
        "manager>pres",
        "manager>exec",
        "know>kw",
        "pres>pw",
        "exec>ew",
        "kw>bus",
        "pw>bus",
        "ew>bus",
        "manager~>bus",
        "bus>orch",
        "orch>render",
      ],
    },
  },
  {
    id: "depth",
    kind: "predefined",
    title: "Views that light up parts",
    text: "One diagram, four scenarios. Each tab lights up the roles that run and shows what that costs.",
    spec: {
      type: "Flowchart",
      title: "Adaptive execution depth",
      nodes: [
        { id: "manager", title: "Manager" },
        { id: "research", title: "Research team" },
        { id: "analysis", title: "Analysis team" },
        { id: "execution", title: "Execution team" },
        { id: "writer", title: "Writer" },
        { id: "ui", title: "UI specialist" },
        { id: "review", title: "Reviewer" },
      ],
      edges: [
        "manager>research",
        "manager>analysis",
        "manager>execution",
        "research>writer",
        "analysis>ui",
        "execution>review",
      ],
      views: [
        { label: "Simple", on: ["manager"], stats: [{ label: "Active logical roles", value: "1" }], note: "What is a database index?" },
        { label: "Moderate", on: ["manager", "writer", "ui"], stats: [{ label: "Active logical roles", value: "3" }], note: "Show me how B-trees work interactively." },
        { label: "Complex", on: ["manager", "research", "analysis", "ui", "review"], stats: [{ label: "Active logical roles", value: "5" }], note: "Analyze this dataset and build an interactive dashboard." },
        { label: "Deep", on: ["manager", "research", "analysis", "execution", "ui", "review"], stats: [{ label: "Active logical roles", value: "6" }], note: "Research competing products, compare architectures and build an interactive report." },
      ],
    },
  },
  {
    id: "refine",
    kind: "predefined",
    title: "A loop and a decision",
    text: "A dashed feedback loop runs up the side with its label, and the commit gate branches into two outcomes.",
    spec: {
      type: "Flowchart",
      nodes: [
        { id: "director", title: "Presentation Director", text: "Select the appropriate medium", icon: "compass" },
        { id: "gen", title: "Generator", text: "Stream HTML, SVG or scene definition", icon: "sparkles" },
        { id: "pred", title: "Predictive Renderer", text: "Show a safe, provisional artifact", tone: "primary", icon: "eye" },
        { id: "eval", title: "Browser & Visual Evaluator", text: "Inspect functionality and appearance", icon: "scan-search" },
        { id: "gate", title: "Commit Gate", text: "Compare versions and validate quality", icon: "git-compare" },
        { id: "commit", title: "Commit improved version", tone: "good" },
        { id: "keep", title: "Keep previous version" },
      ],
      edges: [
        "director>gen",
        "gen>pred",
        "pred>eval",
        "eval>gate",
        "gate>commit",
        "gate>keep",
        { from: "eval", to: "gen", label: "Bounded refinement", style: "dashed" },
      ],
    },
  },
  {
    id: "charts",
    kind: "predefined",
    title: "Charts",
    text: "Bars for categories, lines for change, horizontal bars for long labels, and shares as a donut. All SVG, themed, with hover values.",
    spec: {
      type: "Grid",
      cols: 2,
      children: [
        {
          type: "Chart",
          kind: "bar",
          title: "Weekly active users",
          labels: ["W1", "W2", "W3", "W4", "W5", "W6"],
          series: [
            { name: "Web", values: [420, 480, 510, 620, 700, 760] },
            { name: "Mobile", values: [300, 340, 390, 410, 520, 610] },
          ],
        },
        {
          type: "Chart",
          kind: "line",
          title: "Latency (p95)",
          labels: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
          series: [{ name: "p95", values: [212, 198, 240, 190, 176, 168, 160] }],
          unit: "ms",
        },
        {
          type: "Chart",
          kind: "hbar",
          title: "Time to first useful output",
          data: [
            { label: "Single-agent answer", value: 1.4 },
            { label: "Manager with direct workers", value: 2.1 },
            { label: "Hierarchy with blocking manager", value: 6.8 },
            { label: "Hierarchy with event bus", value: 2.3 },
          ],
          unit: "s",
        },
        {
          type: "Chart",
          kind: "donut",
          title: "Where the time goes",
          data: [
            { label: "Model", value: 62 },
            { label: "Research", value: 18 },
            { label: "Review", value: 12 },
            { label: "Rendering", value: 8 },
          ],
          unit: "%",
        },
      ],
    },
  },
  {
    id: "interactive",
    kind: "predefined",
    title: "Tabs, accordions and a form",
    text: "Details on demand inside aligned split cards. Submitting the form turns its values into the next prompt.",
    spec: {
      type: "Split",
      ratio: "50/50",
      gap: "md",
      children: [
        {
          type: "Card",
          title: "B-tree guide",
          children: [
            {
              type: "Tabs",
              tabs: [
                {
                  label: "Overview",
                  icon: "layout-dashboard",
                  children: [
                    { type: "Text", text: "A **B-tree** keeps keys sorted in wide nodes so a lookup touches only a few disk pages." },
                    {
                      type: "KeyValue",
                      items: [
                        { key: "Lookup", value: "O(log n)" },
                        { key: "Insert", value: "O(log n)" },
                        { key: "Fan-out", value: "100 to 1000" },
                      ],
                    },
                  ],
                },
                {
                  label: "Steps",
                  icon: "list-ordered",
                  children: [
                    {
                      type: "Steps",
                      items: [
                        { title: "Start at the root", status: "done" },
                        { title: "Pick the child range", status: "current" },
                        { title: "Repeat until a leaf", status: "todo" },
                      ],
                    },
                  ],
                },
                {
                  label: "Code",
                  icon: "code",
                  children: [
                    { type: "Code", lang: "sql", code: "CREATE INDEX idx_orders_user\n  ON orders (user_id, created_at);" },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "Stack",
          children: [
            {
              type: "Accordion",
              items: [
                {
                  title: "When does an index hurt?",
                  text: "Every write must update it, so a table with heavy inserts and few reads can get slower.",
                },
                {
                  title: "Why is column order important?",
                  text: "The index is sorted by the first column, then the second. A query that skips the first column cannot use it well.",
                },
              ],
            },
            {
              type: "Form",
              title: "Size an index",
              fields: [
                { name: "rows", label: "Rows", kind: "number", value: 1000000 },
                { name: "key", label: "Key size (bytes)", kind: "slider", min: 4, max: 64, value: 16 },
              ],
              submit: {
                label: "Estimate",
                ask: "Estimate the size of a B-tree index for {rows} rows with a {key}-byte key.",
              },
            },
          ],
        },
      ],
    },
  },
  {
    id: "primitives",
    kind: "predefined",
    title: "Primitives",
    text: "The small parts every answer is built from: status chips, alerts, progress bars, timelines, checklists and actions.",
    spec: {
      type: "Stack",
      children: [
        {
          type: "Row",
          children: [
            { type: "Badge", text: "Healthy", tone: "good" },
            { type: "Badge", text: "At risk", tone: "warn" },
            { type: "Badge", text: "Critical", tone: "bad" },
            { type: "Badge", text: "Beta", tone: "primary", variant: "outline" },
            { type: "Badge", text: "v0.2" },
          ],
        },
        { type: "Alert", tone: "warn", title: "Approximate numbers", text: "Sizes assume 70% page fill and 8 KB pages." },
        {
          type: "Grid",
          children: [
            { type: "Progress", label: "Indexed", value: 72 },
            { type: "Progress", label: "Cache hit rate", value: 94, tone: "good" },
            { type: "Progress", label: "Disk used", value: 81, tone: "warn" },
          ],
        },
        {
          type: "Split",
          ratio: "50/50",
          gap: "md",
          children: [
            {
              type: "Card",
              title: "Timeline",
              icon: "history",
              children: [
                {
                  type: "Timeline",
                  items: [
                    { when: "1970", title: "B-trees introduced", text: "Bayer and McCreight." },
                    { when: "1979", title: "Ubiquitous", text: "Comer calls them ubiquitous." },
                    { when: "Today", title: "Every major database" },
                  ],
                },
              ],
            },
            {
              type: "Card",
              title: "Checklist",
              icon: "list-checks",
              children: [
                {
                  type: "List",
                  checklist: true,
                  items: [
                    { text: "Index the columns you filter on" },
                    { text: "Put the most selective column first" },
                    { text: "Drop unused indexes", done: false },
                  ],
                },
                {
                  type: "Row",
                  children: [
                    { type: "Kbd", keys: ["Ctrl", "K"] },
                    { type: "Text", text: "opens the command menu", tone: "muted", size: "sm" },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "Row",
          children: [
            { type: "Button", label: "Explain with a 3D model", variant: "primary", icon: "box", ask: "Show a B-tree as a 3D model" },
            { type: "Button", label: "Compare with LSM trees", icon: "git-compare" },
            { type: "Button", label: "Read the paper", variant: "ghost", href: "https://en.wikipedia.org/wiki/B-tree", icon: "external-link" },
          ],
        },
      ],
    },
  },
  {
    id: "layout",
    kind: "predefined",
    title: "Data-only layout: Compare",
    text: "Compare fixes the structure in advance: options, criteria table and verdict. The model sends data only, using roughly a third of the tokens of a composed tree.",
    spec: {
      type: "Compare",
      items: [
        { name: "B-tree", tagline: "Balanced pages on disk", pros: ["Fast range scans", "Predictable reads"], cons: ["Random writes"], best: true },
        { name: "LSM tree", tagline: "Append, then merge", pros: ["Very fast writes", "Compresses well"], cons: ["Reads check several levels"] },
        { name: "Hash index", tagline: "One lookup by key", pros: ["Fastest exact match"], cons: ["No ranges", "No ordering"] },
      ],
      criteria: [
        { label: "Point lookup", values: ["Fast", "Medium", "Fastest"] },
        { label: "Range scan", values: ["Fast", "Medium", "Not supported"] },
        { label: "Write heavy", values: ["Medium", "Best", "Fast"] },
      ],
      verdict: "Use a B-tree unless writes dominate, then choose an LSM tree.",
    },
  },
  {
    id: "custom",
    kind: "custom",
    title: "Custom code, in a sandbox",
    text: "When no built-in or registered component fits, the model writes isolated HTML, CSS and script. It runs in a self-sizing sandboxed iframe with no access to your page or cookies while still inheriting your theme.",
    spec: {
      type: "Html",
      title: "Insert into a B-tree",
      css: ".bt{display:flex;flex-direction:column;gap:12px}.bt-row{display:flex;gap:8px;flex-wrap:wrap}.bt-key{min-width:44px;padding:10px 12px;border-radius:10px;border:1px solid var(--nx-border,rgba(127,127,127,.3));text-align:center;font:600 14px/1 ui-monospace,monospace;transition:background .3s,border-color .3s}.bt-key[data-new]{background:color-mix(in srgb,var(--nx-primary,#155dfc) 18%,transparent);border-color:var(--nx-primary,#155dfc)}.bt button{align-self:flex-start;min-height:38px;padding:0 16px;border-radius:10px;border:0;background:var(--nx-primary,#155dfc);color:#ffffff;font:600 13.5px/1 inherit;cursor:pointer}",
      html: '<div class="bt"><div class="bt-row" id="row"></div><button type="button" id="add">Insert a key</button></div><script>var keys=[12,30,47],row=document.getElementById("row");function draw(n){row.innerHTML="";keys.forEach(function(k){var d=document.createElement("div");d.className="bt-key";d.textContent=k;if(k===n)d.setAttribute("data-new","");row.appendChild(d)})}draw();document.getElementById("add").onclick=function(){var k=Math.floor(Math.random()*90)+5;if(keys.indexOf(k)<0){keys.push(k);keys.sort(function(a,b){return a-b})}draw(k)}</script>',
    },
  },
];
