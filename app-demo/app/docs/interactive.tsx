"use client";

import { useState, useSyncExternalStore } from "react";
import { NetraUi } from "netra-engine/ui/react";
import { highlightCode } from "netra-engine/ui";
import { CopyBrief, Example, LearningExample } from "./Examples";
import { Measurements } from "./Geometry";
import { Rotor } from "./Rotor";

export function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState("Copy");
  return <button type="button" className="nd-copy" onClick={() => {
    (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => setState("Copied"), () => setState("Select and copy"));
    window.setTimeout(() => setState("Copy"), 1800);
  }}><span aria-live="polite">{state}</span></button>;
}

export function CodeBlock({ code, lang, title }: { code: string; lang?: string; title?: string }) {
  return <figure className="nd-block">
    <figcaption><span>{title ?? (lang === "txt" || !lang ? "text" : lang)}</span><CopyButton text={code} /></figcaption>
    <pre tabIndex={0}><code className="nx-hl" dangerouslySetInnerHTML={{ __html: highlightCode(code, lang ?? "") }} /></pre>
  </figure>;
}

const MANAGERS = { npm: "npm install", pnpm: "pnpm add", yarn: "yarn add", bun: "bun add" } as const;
type Manager = keyof typeof MANAGERS;
const CHANGE = "netra-docs:pm";
const subscribe = (notify: () => void) => { window.addEventListener(CHANGE, notify); return () => window.removeEventListener(CHANGE, notify); };
let chosen: Manager | undefined;
function current(): Manager {
  if (!chosen) {
    try { const saved = localStorage.getItem("netra-docs:pm"); chosen = saved && saved in MANAGERS ? (saved as Manager) : "npm"; }
    catch { chosen = "npm"; }
  }
  return chosen;
}

/** One install command in four package managers. The choice is shared by every block and remembered. */
export function InstallTabs({ packages }: { packages: string }) {
  const manager = useSyncExternalStore(subscribe, current, () => "npm" as Manager);
  const command = `${MANAGERS[manager]} ${packages}`;
  return <figure className="nd-block">
    <figcaption>
      <div className="nd-tabs" role="group" aria-label="Package manager">
        {(Object.keys(MANAGERS) as Manager[]).map((name) => <button key={name} type="button" aria-pressed={name === manager} onClick={() => {
          chosen = name;
          try { localStorage.setItem("netra-docs:pm", name); } catch { /* private mode */ }
          window.dispatchEvent(new Event(CHANGE));
        }}>{name}</button>)}
      </div>
      <CopyButton text={command} />
    </figcaption>
    <pre tabIndex={0}><code className="nx-hl" dangerouslySetInnerHTML={{ __html: highlightCode(command, "sh") }} /></pre>
  </figure>;
}

/** A live Netra UI preview with the JSON that produced it. */
export function UiExample({ source }: { source: string }) {
  const [asked, setAsked] = useState("");
  const [view, setView] = useState<"Preview" | "JSON" | "React">("Preview");
  let spec: unknown;
  try { spec = JSON.parse(source); } catch { return <CodeBlock code={source} lang="json" />; }
  const react = `"use client";

import { NetraUi, NetraUiStyles } from "netra-engine/ui/react";

const spec = ${source};

export default function Answer() {
  return (
    <>
      <NetraUiStyles />
      <NetraUi spec={spec} />
    </>
  );
}`;
  return <div className="nd-example">
    <div className="nd-tabs nd-views" role="group" aria-label="Example view">
      {(["Preview", "JSON", "React"] as const).map(name =>
        <button type="button" key={name} aria-pressed={view === name} onClick={() => setView(name)}>{name}</button>)}
      <CopyButton text={view === "React" ? react : source} />
    </div>
    <div className="nd-preview" hidden={view !== "Preview"}>
      <NetraUi spec={spec} onAsk={setAsked} />
      {asked && <p className="nd-asked" role="status">Your app would send: {asked}</p>}
    </div>
    {view !== "Preview" && <pre className="nd-source" tabIndex={0}><code className="nx-hl" dangerouslySetInnerHTML={{ __html: highlightCode(view === "React" ? react : source, view === "React" ? "tsx" : "json") }} /></pre>}
  </div>;
}

export function Demo({ name }: { name: string }) {
  if (name === "learning") return <LearningExample />;
  if (name === "measurements") return <Measurements />;
  return <Example mode={name} />;
}

export function RotorDemo({ source }: { source: string }) {
  return <Rotor source={source} />;
}

export function Brief({ text }: { text: string }) {
  return <CopyBrief text={text} />;
}
