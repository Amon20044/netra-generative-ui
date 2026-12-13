"use client";

import * as React from "react";
import { formatWorked } from "./narrate.js";

/** One line in the opened "Thinking" panel: a plain sentence, how far it got, and the pages it read. */
export interface ThinkingStep {
  key: string;
  text: string;
  status: "done" | "running" | "error";
  sources?: Array<{ title: string; url: string }>;
}

export type ThinkingState = "working" | "done" | "cut" | "failed" | "stopped";

export interface ThinkingDisclosureProps {
  state: ThinkingState;
  /** Time spent so far (working) or in total (finished). */
  elapsedMs: number;
  steps: ThinkingStep[];
  /** Start open. */
  expanded?: boolean;
  /** Shown under the header whether open or not: things that need the reader (an approval card). */
  alert?: React.ReactNode;
  /** Shown at the end of the open panel (a Stop button, a technical inspector). */
  footer?: React.ReactNode;
  /** Marks the root, so host CSS can target it (`data-nx-agent`, `data-nx-ws`). */
  rootAttr?: "data-nx-agent" | "data-nx-ws";
  className?: string;
}

const CSS =
  "@keyframes nx-think-shine{0%{background-position:120% 0}100%{background-position:-120% 0}}" +
  "@keyframes nx-think-pulse{0%,100%{transform:scale(1);opacity:1}50%{transform:scale(.6);opacity:.5}}" +
  "@keyframes nx-think-in{from{opacity:0;transform:translateY(-2px)}to{opacity:1;transform:none}}" +
  ".nx-think-head{all:unset;box-sizing:border-box;cursor:pointer;display:inline-flex;align-items:center;gap:6px;min-height:28px;max-width:100%;padding:2px 8px;margin-left:-8px;border-radius:8px;transition:background .14s ease,color .14s ease}" +
  ".nx-think-head:hover{background:color-mix(in srgb,currentColor 7%,transparent)}" +
  ".nx-think-head:focus-visible{outline:2px solid var(--nx-primary,#d97757);outline-offset:1px}" +
  ".nx-think-label{font-weight:500;white-space:nowrap}" +
  ".nx-think-live{background:linear-gradient(100deg,currentColor 0%,currentColor 38%,color-mix(in srgb,currentColor 30%,transparent) 50%,currentColor 62%,currentColor 100%);background-size:220% 100%;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:nx-think-shine 2s linear infinite}" +
  ".nx-think-chev{flex:none;opacity:.55;transition:transform .2s ease}" +
  ".nx-think-head[aria-expanded=true] .nx-think-chev{transform:rotate(90deg)}" +
  ".nx-think-panel{margin:6px 0 4px 3px;padding:2px 0 2px 16px;border-left:1px solid color-mix(in srgb,currentColor 16%,transparent);display:grid;gap:8px;animation:nx-think-in .18s ease both}" +
  ".nx-think-steps{margin:0;padding:0;list-style:none;display:grid;gap:7px}" +
  ".nx-think-step{position:relative;line-height:1.55}" +
  ".nx-think-step::before{content:'';position:absolute;left:-19.5px;top:.62em;width:6px;height:6px;border-radius:999px;background:var(--nx-think-dot,color-mix(in srgb,currentColor 45%,transparent));box-shadow:0 0 0 3px var(--nx-think-bg,transparent)}" +
  ".nx-think-step[data-status=running]::before{--nx-think-dot:var(--nx-primary,#d97757);animation:nx-think-pulse 1.3s ease-in-out infinite}" +
  ".nx-think-step[data-status=error]::before{--nx-think-dot:#e5484d}" +
  ".nx-think-src{display:flex;flex-wrap:wrap;gap:6px;margin-top:5px}" +
  ".nx-think-src a{color:inherit;text-decoration:none;font-size:12px;line-height:20px;padding:0 8px;border-radius:999px;border:1px solid color-mix(in srgb,currentColor 18%,transparent);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;transition:background .14s ease}" +
  ".nx-think-src a:hover{background:color-mix(in srgb,currentColor 7%,transparent)}" +
  "@media (prefers-reduced-motion:reduce){.nx-think-live,.nx-think-step,.nx-think-panel{animation:none!important}.nx-think-live{-webkit-text-fill-color:currentColor;background:none}}";

const headline = (state: ThinkingState, ms: number): string =>
  state === "working" ? "Thinking" : state === "done" ? (ms >= 1000 ? `Thought for ${formatWorked(ms)}` : "Thought it through") : state === "cut" ? "Stopped before it finished" : state === "stopped" ? "Stopped" : "Ran into a problem";

/**
 * The way ChatGPT and Claude show a model at work: one quiet line. "Thinking" shimmers while it works, with a timer, and becomes
 * "Thought for 48s" when it is done. Click it to open a short story of what happened, in plain sentences, with the pages it read.
 * Nothing else is shown unless the reader has to act (an approval). Uses `currentColor` and the host's `--nx-*` tokens.
 */
export function ThinkingDisclosure({ state, elapsedMs, steps, expanded = false, alert, footer, rootAttr = "data-nx-agent", className }: ThinkingDisclosureProps): React.ReactElement {
  const [open, setOpen] = React.useState(expanded);
  const panelId = React.useId();
  const working = state === "working";
  const root = { [rootAttr]: "" } as Record<string, string>;
  return (
    <div {...root} className={className} style={{ fontSize: 13.5, lineHeight: 1.5 }}>
      <style>{CSS}</style>
      <button
        type="button"
        className="nx-think-head"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        title={open ? "Hide" : "Show the steps"}
      >
        <span className={`nx-think-label${working ? " nx-think-live" : ""}`} aria-live="polite">{headline(state, elapsedMs)}</span>
        {working && elapsedMs >= 1000 ? <span style={{ opacity: 0.5, fontVariantNumeric: "tabular-nums", flex: "none" }}>{formatWorked(elapsedMs)}</span> : null}
        <svg className="nx-think-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
      {alert}
      {open ? (
        <div id={panelId} className="nx-think-panel" style={{ fontSize: 13, opacity: 0.86 }}>
          {steps.length ? (
            <ol className="nx-think-steps">
              {steps.map((s) => (
                <li key={s.key} className="nx-think-step" data-status={s.status}>
                  <span>{s.text}</span>
                  {s.sources?.length ? (
                    <span className="nx-think-src">
                      {s.sources.slice(0, 8).map((src, k) => (
                        <a key={k} href={src.url} target="_blank" rel="noreferrer" title={src.url}>{src.title}</a>
                      ))}
                    </span>
                  ) : null}
                </li>
              ))}
              {state === "done" ? <li className="nx-think-step" data-status="done" style={{ opacity: 0.7 }}>Done</li> : null}
            </ol>
          ) : (
            <p style={{ margin: 0, opacity: 0.7 }}>{working ? "Getting started…" : "Nothing to show."}</p>
          )}
          {footer}
        </div>
      ) : null}
    </div>
  );
}

/** Ticks once a second while `on`, so the timer moves. */
export function useNow(on: boolean): number {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}
