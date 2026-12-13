/** Sidebar order. Each slug has a Markdown file in ./content ("" is index.md). */
export const NAV: { title: string; slugs: string[] }[] = [
  { title: "Get started", slugs: ["", "quickstart", "models", "agent", "accounts"] },
  { title: "Netra UI", slugs: ["ui", "ui/components", "ui/catalogue", "ui/layouts", "ui/tables", "ui/charts", "ui/flowchart", "ui/composition", "ui/forms", "ui/react", "ui/children", "ui/sandbox", "ui/theming", "ui/icons", "ui/security"] },
  { title: "OpenUI Lang", slugs: ["openui", "openui/blocks", "rules", "extend", "primitives", "data", "design", "storage"] },
  { title: "Answers", slugs: ["answers", "templates", "diagrams", "three", "heart", "motion", "geometry", "tools"] },
  { title: "Reliability", slugs: ["parser", "streaming", "errors"] },
  { title: "API reference", slugs: ["api", "api/server", "api/client", "api/ui", "api/openui", "api/agent", "api/stream", "api/other"] },
];

export const SLUGS = NAV.flatMap((g) => g.slugs);
export const urlFor = (slug: string) => (slug ? "/docs/" + slug : "/docs");
