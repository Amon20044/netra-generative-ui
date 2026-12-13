"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, Code2, Copy, LayoutGrid, Play, RotateCcw, Search, X } from "lucide-react";
import { defineUiBinding, normalizeUi, searchUiCatalog } from "netra-engine/ui";
import { NetraUi } from "netra-engine/ui/react";
import type { ArtifactTheme } from "netra-engine/client";
import s from "./Explorer.module.css";

export interface Entry {
  name: string;
  use: string;
  sig: string;
  props?: string;
  example?: unknown;
}
export interface Branch {
  id: string;
  title: string;
  when: string;
  items: Entry[];
}

const flow = {
  type: "Flowchart",
  dir: "down",
  nodes: [
    { id: "order", title: "Order placed", text: "Payment received", tone: "info" },
    { id: "stock", title: "In stock?", text: "Check inventory", icon: "boxes", tone: "primary" },
    { id: "ship", title: "Dispatch", text: "Send tracking link", tone: "good" },
    { id: "wait", title: "Wait for stock", text: "Notify the buyer", tone: "warn" },
  ],
  edges: ["order>stock", "stock>ship:Yes", "stock~>wait:No"],
  views: [
    {
      label: "Available",
      on: ["order", "stock", "ship"],
      note: "The warehouse packs the order and sends a tracking link.",
    },
    {
      label: "Back order",
      on: ["order", "stock", "wait"],
      note: "The buyer gets a new estimate before the order ships.",
    },
  ],
};
const bindings = {
  quote: defineUiBinding(
    (value) => {
      if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 25)
        throw Error("Expected 1 to 25 seats");
      return value;
    },
    (seats) => ({ total: seats * 12 }),
  ),
};
const examples: Record<string, unknown> = {
  Flowchart: flow,
  Html: {
    type: "Html",
    title: "Seat calculator",
    html: '<label>Team seats <input type="number" min="1" max="25" value="3"></label><button>Get price</button><output aria-live="polite">Choose 1 to 25 seats.</output>',
    css: "body{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:16px}input,button{font:inherit;border:1px solid #8886;border-radius:10px;padding:8px 12px}input{width:70px;margin-left:6px}button{cursor:pointer;background:var(--nx-primary,#185afc);color:white}output{width:100%}",
    js: `document.querySelector("button").onclick = async () => {
  const seats = document.querySelector("input").valueAsNumber;
  const out = document.querySelector("output");
  try {
    const quote = await netra.call("quote", seats);
    out.textContent = "$" + quote.total + " per month";
  } catch {
    out.textContent = "Enter a whole number from 1 to 25.";
  }
};`,
  },
  Dashboard: {
    type: "Dashboard",
    summary: "This week",
    kpis: [
      ["Visitors", "12,410", 0.14],
      ["New accounts", "820", 0.09],
    ],
  },
  Report: {
    type: "Report",
    summary: "Release notes",
    sections: [{ title: "Search", text: "Find conversations by the words in a reply." }],
  },
  Compare: {
    type: "Compare",
    items: [
      { name: "Solo", price: "$12", pros: ["One seat"] },
      { name: "Team", price: "$36", pros: ["Three seats", "Shared projects"] },
    ],
  },
  Detail: {
    type: "Detail",
    title: "Field study",
    facts: [
      ["Duration", "2 weeks"],
      ["Location", "Coastal forest"],
    ],
  },
  Guide: { type: "Guide", summary: "Share a report", steps: ["Open the report", "Choose Share", "Copy the link"] },
  TopSplit: {
    type: "TopSplit",
    top: ["Heading", "Today"],
    left: ["Stat", "Orders", "48"],
    right: ["Stat", "Shipped", "36"],
  },
  Bento: { type: "Bento", cols: 2, cells: [{ child: ["Stat", "Teams", "24"] }, { child: ["Stat", "Projects", "126"] }] },
};
const docs: Record<string, string> = {
  Html: "sandbox",
  Flowchart: "flowchart",
  Table: "tables",
  Chart: "charts",
  Tabs: "composition",
  Sheet: "composition",
  Icon: "icons",
};
const json = (value: unknown) => JSON.stringify(value, null, 2);

export function Explorer({
  branches,
  layouts,
  theme,
  ask,
}: {
  branches: Branch[];
  layouts: Entry[];
  theme: ArtifactTheme;
  ask: (text: string) => void;
}) {
  const groups = useMemo(
    () => [...branches, { id: "layouts", title: "Layouts", when: "Compose a complete answer.", items: layouts }],
    [branches, layouts],
  );
  const all = useMemo(() => groups.flatMap((g) => g.items.map((e) => ({ ...e, group: g }))), [groups]);
  const [name, select] = useState("Flowchart");
  const [query, search] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const current = all.find((e) => e.name === name) ?? all[0]!;
  const q = query.toLowerCase().trim();
  const hits = useMemo(() => {
    if (!q) return [];
    const order = searchUiCatalog(q, 100).map((r) => r.name);
    return all
      .filter(
        (e) => order.includes(e.name) || e.name.toLowerCase().includes(q) || e.group.title.toLowerCase().includes(q),
      )
      .sort(
        (a, b) =>
          (order.includes(a.name) ? order.indexOf(a.name) : 100) - (order.includes(b.name) ? order.indexOf(b.name) : 100),
      );
  }, [all, q]);
  useEffect(() => {
    const sync = () => {
      const next = new URLSearchParams(location.hash.slice(1)).get("component");
      if (next && all.some((e) => e.name === next)) select(next);
    };
    const focus = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !(e.target as Element)?.closest("input,textarea,[contenteditable]")
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    sync();
    window.addEventListener("hashchange", sync);
    window.addEventListener("keydown", focus);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("keydown", focus);
    };
  }, [all]);
  function choose(item: string) {
    select(item);
    window.history.pushState(window.history.state, "", "#component=" + encodeURIComponent(item));
  }
  const row = (e: Entry) => (
    <button key={e.name} type="button" aria-current={name === e.name ? "true" : undefined} onClick={() => choose(e.name)}>
      {e.name}
    </button>
  );
  return (
    <section id="catalogue" className={s.lib}>
      <header>
        <h1>Component library</h1>
        <p>Choose a component, try it live and edit its inputs. Every example uses the same theme as the page.</p>
      </header>
      <div className={s.shell}>
        <aside>
          <label className={s.search}>
            <Search size={16} />
            <input
              ref={input}
              placeholder="Find a component"
              aria-label="Find a component"
              value={query}
              onChange={(e) => search(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") search("");
                if (e.key === "Enter" && hits[0]) choose(hits[0].name);
              }}
            />
            {q ? (
              <button aria-label="Clear search" onClick={() => search("")}>
                <X size={15} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </label>
          <nav aria-label="Component categories">
            {q ? (
              hits.length ? (
                hits.map(row)
              ) : (
                <p>No matches. Try “chart” or “sheet”.</p>
              )
            ) : (
              groups.map((g) => (
                <details key={g.id} open={current.group.id === g.id}>
                  <summary>
                    <ChevronDown size={14} />
                    {g.title}
                    <span>{g.items.length}</span>
                  </summary>
                  {g.items.map(row)}
                </details>
              ))
            )}
          </nav>
        </aside>
        <Workbench key={current.name} entry={current} theme={theme} ask={ask} />
      </div>
    </section>
  );
}

function Workbench({
  entry,
  theme,
  ask,
}: {
  entry: Entry & { group: Branch };
  theme: ArtifactTheme;
  ask: (text: string) => void;
}) {
  const sample = examples[entry.name] ?? entry.example;
  const [draft, edit] = useState(json(sample));
  const [spec, render] = useState(sample);
  const [code, toggle] = useState(false);
  const [error, warn] = useState("");
  const [copied, copy] = useState(false);
  function run() {
    try {
      if (draft.length > 60000) throw Error("Keep this example under 60,000 characters.");
      const next: unknown = JSON.parse(draft);
      if (!normalizeUi(next)) throw Error("Check the component name and required inputs.");
      render(next);
      toggle(false);
      warn("");
    } catch (err) {
      warn(err instanceof Error ? err.message : "Check the JSON.");
    }
  }
  const doc =
    entry.group.id === "layouts" ? "layouts" : entry.group.id === "forms" ? "forms" : (docs[entry.name] ?? "components");
  return (
    <article className={s.work}>
      <div className={s.header}>
        <span>{entry.group.title}</span>
        <a href={"/docs/ui/" + doc}>
          Read guide <ArrowUpRight size={14} />
        </a>
      </div>
      <h2>{entry.name}</h2>
      <p>{entry.use}</p>
      <div className={s.box}>
        <div className={s.tools}>
          <button aria-pressed={!code} onClick={() => toggle(false)}>
            <LayoutGrid size={15} />
            Preview
          </button>
          <button aria-pressed={code} onClick={() => toggle(true)}>
            <Code2 size={16} />
            Edit JSON
          </button>
          <button
            aria-label="Copy JSON"
            className={s.copy}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(draft);
                copy(true);
                setTimeout(() => copy(false), 1800);
              } catch {
                warn("Select the JSON and copy it from the editor.");
                toggle(true);
              }
            }}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </button>
        </div>
        {code ? (
          <div className={s.code}>
            <textarea
              aria-label="Component JSON"
              value={draft}
              spellCheck={false}
              onChange={(e) => {
                edit(e.target.value);
                warn("");
              }}
            />
            {error ? <p role="alert">{error}</p> : null}
            <div className={s.tools}>
              <button
                onClick={() => {
                  edit(json(sample));
                  warn("");
                }}
              >
                <RotateCcw size={14} />
                Reset
              </button>
              <button className={s.run} onClick={run}>
                <Play size={14} />
                Run example
              </button>
            </div>
          </div>
        ) : (
          <div className={s.stage}>
            <NetraUi spec={spec} theme={theme} onAsk={ask} bindings={bindings} />
          </div>
        )}
      </div>
      <div className={s.inputs}>
        <strong>Inputs</strong>
        <code>{entry.props || entry.sig}</code>
        {entry.props && entry.sig !== entry.name ? (
          <>
            <strong>Compact syntax</strong>
            <code>{entry.sig}</code>
          </>
        ) : null}
        {entry.name === "Html" ? (
          <p>
            This frame calls <code>quote</code>, a local example that accepts 1 to 25 seats at $12 each. No API key
            needed.
          </p>
        ) : null}
      </div>
    </article>
  );
}
