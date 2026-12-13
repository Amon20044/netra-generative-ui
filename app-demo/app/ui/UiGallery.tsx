"use client";

import { useMemo, useState } from "react";
import { Explorer, type Entry, type Branch } from "./Explorer";
import { NetraUi } from "netra-engine/ui/react";
import type { ArtifactTheme } from "netra-engine/client";
import { AccentDock, useBoardTheme } from "../components/ThemeControls";
import { SiteHeader } from "../components/landing/SiteHeader";
import { DeltaShowcase } from "../components/landing/DeltaShowcase";
import type { AccentName } from "../lib/theme";

interface Example {
  id: string;
  title: string;
  text: string;
  kind: "predefined" | "spatial" | "custom";
  spec: unknown;
  json: string;
}

interface Recipe {
  name: string;
  title: string;
  when: string;
  tree: unknown;
}

const DARK_ACCENT_HEX: Record<AccentName, string> = {
  blue: "#3392ff",
  violet: "#a684ff",
  pink: "#fb64b6",
  red: "#ff6467",
  orange: "#ff8904",
  green: "#05df72",
  graphite: "#a1a1a1",
};

const QUICK_NAV = [
  { href: "#calculator", label: "Live calculator" },
  { href: "#spatial", label: "Spatial layouts" },
  { href: "#deltas", label: "Custom React & Deltas" },
  { href: "#dashboard", label: "Dashboard" },
  { href: "#hierarchy", label: "Flowcharts" },
  { href: "#charts", label: "Charts" },
  { href: "#interactive", label: "Forms & Tabs" },
  { href: "#custom", label: "HTML sandbox" },
  { href: "#recipes", label: "Recipes" },
  { href: "#catalogue", label: "All components" },
];

/** The /ui component catalogue built on BoardUI tokens, live ThemeToggle and AccentDock. */
export function UiGallery({ examples, layouts, branches, recipes }: { examples: Example[]; layouts: Entry[]; branches: Branch[]; recipes: Recipe[] }) {
  const { artifactTheme, mode, accent } = useBoardTheme();
  const [asked, setAsked] = useState<string | null>(null);
  const ask = (text: string) => {
    setAsked(text);
    window.setTimeout(() => setAsked(null), 4200);
  };

  /** Keeps every NetraUi block and sandboxed iframe synced with BOTH light/dark mode and all 7 BoardUI accents. */
  const galleryTheme: ArtifactTheme = useMemo(() => {
    const primary = mode === "dark" ? DARK_ACCENT_HEX[accent] : artifactTheme.primary;
    const palette = primary ? [primary, ...(artifactTheme.palette?.slice(1) ?? [])] : artifactTheme.palette;
    return { ...artifactTheme, primary, palette };
  }, [artifactTheme, mode, accent]);

  return (
    <div className="netra-ui-page">
      <style>{PAGE_CSS}</style>

      <SiteHeader tryHref="/demo" />

      <main className="nup-main">
        <Explorer branches={branches} layouts={layouts} theme={galleryTheme} ask={ask} />
        <nav className="nup-quicknav" aria-label="Jump to section">
          {QUICK_NAV.map(item=><a className="nup-pill" key={item.href} href={item.href}>{item.label}</a>)}
        </nav>

        {/* Live Custom React + Streaming Deltas Showcase */}
        <section id="deltas" className="nup-example">
          <div className="nup-ex-head">
            <span className="board-chip board-chip-blue">Custom React + Deltas</span>
            <h2>Keep a component’s state as its data changes</h2>
            <p>
              Pin a service while the figures update. The card keeps your selection as new values arrive.
            </p>
          </div>
          <div className="nup-delta-wrap">
            <DeltaShowcase theme={galleryTheme} />
          </div>
        </section>

        {/* Every live NetraUi showcase example */}
        {examples.map((e) => (
          <section key={e.id} id={e.id} className="nup-example">
            <div className="nup-ex-head">
              <span
                className={`board-chip ${
                  e.kind === "custom"
                    ? "board-chip-amber"
                    : e.kind === "spatial"
                      ? "board-chip-lime"
                      : "board-chip-blue"
                }`}
              >
                {e.kind === "custom" ? "Sandboxed HTML" : e.kind === "spatial" ? "Spatial layout" : "Predefined"}
              </span>
              <h2>{e.title}</h2>
              <p>{e.text}</p>
            </div>
            <div className="board-shell nup-stage">
              <NetraUi spec={e.spec} theme={galleryTheme} onAsk={ask} />
            </div>
            <details className="nup-json">
              <summary>Inspect the JSON spec</summary>
              <pre>
                <code>{e.json}</code>
              </pre>
            </details>
          </section>
        ))}

        {/* Recipes: ready blocks a model copies, then mixes */}
        <section className="nup-catalogue" id="recipes">
          <div className="nup-ex-head">
            <span className="board-chip board-chip-lime">Recipes</span>
            <h2>Ready blocks to mix and match</h2>
            <p>Each recipe is one short tuple the model copies and fills with real data. Any part combines with any other component.</p>
          </div>
          <div className="nup-recipes">
            {recipes.map((r) => (
              <article key={r.name} className="nup-recipe">
                <header>
                  <b>{r.title}</b>
                  <span>{r.when}</span>
                </header>
                <div className="board-shell nup-recipe-stage">
                  <NetraUi spec={r.tree} theme={galleryTheme} onAsk={ask} />
                </div>
                <details className="nup-json">
                  <summary>Tuple</summary>
                  <pre>
                    <code>{JSON.stringify(r.tree)}</code>
                  </pre>
                </details>
              </article>
            ))}
          </div>
        </section>

      </main>

      {asked ? (
        <div className="nup-toast" role="status">
          Follow-up action: &quot;{asked}&quot;
        </div>
      ) : null}

      <AccentDock />
    </div>
  );
}

const PAGE_CSS = `
.netra-ui-page {
  min-height: 100dvh;
  background: var(--bg);
  color: var(--fg);
  font-family: var(--font-sans);
  overflow-x: clip;
  padding-bottom: calc(116px + env(safe-area-inset-bottom));
}
.nup-main {
  max-width: 1120px;
  margin: 0 auto;
  padding: 0 16px;
}
@media (min-width: 768px) {
  .nup-main { padding: 0 24px; }
}
.nup-quicknav {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}
.nup-pill {
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 0 12px;
  border-radius: 9999px;
  border: 1px solid var(--border);
  background: var(--panel);
  color: var(--fg-muted);
  font-size: 12.5px;
  font-weight: 550;
  text-decoration: none;
  transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
}
.nup-pill:hover {
  color: var(--fg);
  border-color: var(--border-strong);
  background: var(--bg-hover);
}
.nup-example,
.nup-catalogue {
  margin-top: clamp(40px, 5vw, 60px);
  scroll-margin-top: 76px;
}
.nup-ex-head {
  display: grid;
  gap: 8px;
  justify-items: start;
}
.nup-ex-head h2 {
  margin: 0;
  font-size: clamp(21px, 2.4vw, 28px);
  letter-spacing: -0.026em;
  font-weight: 700;
  color: var(--fg);
}
.nup-ex-head p {
  margin: 0;
  color: var(--fg-muted);
  max-width: 66ch;
  font-size: 14.5px;
  line-height: 1.58;
}
.nup-delta-wrap {
  margin-top: 18px;
}
.nup-stage {
  margin-top: 18px;
  padding: clamp(14px, 2.4vw, 22px);
  min-width: 0;
}
.nup-json {
  margin-top: 10px;
}
.nup-json summary {
  cursor: pointer;
  font-size: 13px;
  font-weight: 550;
  color: var(--fg-muted);
  width: max-content;
  min-height: 32px;
  display: inline-flex;
  align-items: center;
}
.nup-json summary:hover { color: var(--fg); }
.nup-json pre {
  margin: 8px 0 0;
  max-height: 320px;
  overflow: auto;
  padding: 14px 16px;
  border-radius: 14px;
  border: 1px solid var(--border);
  background: var(--shell);
  font: 12px/1.55 var(--font-mono);
  color: var(--fg-muted);
}
.nup-recipes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px;
}
.nup-recipe {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.nup-recipe header { display: grid; gap: 2px; }
.nup-recipe header b { font-size: 15px; font-weight: 600; color: var(--fg); }
.nup-recipe header span { font-size: 13px; color: var(--fg-muted); }
.nup-recipe-stage { padding: 16px; flex: 1 1 auto; }
@media (max-width: 1039px) {
  .nup-recipes { grid-template-columns: minmax(0, 1fr); }
}
.nup-group {
  margin-top: 28px;
}
.nup-group h3 {
  margin: 0 0 12px;
  font-size: 12px;
  font-weight: 650;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--fg-muted);
}
.nup-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.nup-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 16px;
  min-width: 0;
}
.nup-card b {
  font-size: 14.5px;
  font-weight: 650;
  color: var(--fg);
}
.nup-card p {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--fg-muted);
}
.nup-card code {
  font: 11.5px/1.5 var(--font-mono);
  color: var(--accent-text);
  background: var(--accent-soft-bg);
  padding: 6px 8px;
  border-radius: 8px;
  margin-top: auto;
  overflow-wrap: anywhere;
}
.nup-toast {
  position: fixed;
  left: 50%;
  bottom: calc(74px + env(safe-area-inset-bottom));
  transform: translateX(-50%);
  z-index: 50;
  max-width: min(560px, calc(100vw - 32px));
  padding: 10px 16px;
  border-radius: 12px;
  background: var(--fg);
  color: var(--fg-inverse);
  font-size: 13.5px;
  font-weight: 550;
  box-shadow: var(--shadow-float);
}
@media (max-width: 860px) {
  .nup-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 560px) {
  .nup-grid { grid-template-columns: minmax(0, 1fr); }
  .nup-hero { margin-top: 16px; border-radius: 18px; }
}
`;
