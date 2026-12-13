"use client";

import * as React from "react";
import { layerNodes, summarizeRun, type RunNode, type RunState, type RunToolCall } from "../agent/state.js";
import type { RunCommand } from "../agent/run.js";
import { ThinkingDisclosure, useNow, type ThinkingStep } from "./ThinkingDisclosure.js";

export interface RunWorkspaceViewProps {
  run: RunState | null | undefined;
  /** The answer is still streaming (keeps the live look between events). */
  working?: boolean;
  /** Stop / approve / reject. Without it the buttons are not shown. */
  onCommand?: (command: RunCommand) => void;
  /** Start with the steps open. */
  expanded?: boolean;
  /** Start with the technical inspector open (implies `inspector`). */
  technical?: boolean;
  /** Offer a "Technical details" link in the open panel: task graph, tool calls with latency and cost, the event log. Default false, so
   * people only ever read plain sentences. */
  inspector?: boolean;
  /** @deprecated The collapsed view no longer lists recent lines; kept so existing callers still compile. */
  liveLines?: number;
  className?: string;
}

const fmt = (ms?: number) => (ms === undefined ? "" : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`);
const btn: React.CSSProperties = { all: "unset", cursor: "pointer", padding: "2px 10px", borderRadius: 999, border: "1px solid color-mix(in srgb, currentColor 28%, transparent)", fontSize: 12, lineHeight: "20px" };
const linkBtn: React.CSSProperties = { all: "unset", cursor: "pointer", fontSize: 12, opacity: 0.6, textDecoration: "underline", textUnderlineOffset: 2, justifySelf: "start" };
const time = (iso?: string) => (iso ? Date.parse(iso) : NaN);

/** A lookup as a sentence: "Searching for “propeller”: 2 sources." */
function lookupText(t: RunToolCall): string {
  const what = t.summary ?? "Looked something up";
  if (t.status === "failed") return `${what}: that didn't work, so I carried on.`;
  if (t.status === "denied") return `${what}: skipped.`;
  if (t.status === "cached") return `${what}: I already had it.`;
  return t.result ? `${what}: ${t.result}.` : what;
}

/**
 * The live agent workspace, shown the way ChatGPT and Claude show thinking: one line, "Thinking" with a timer while the agents work and
 * "Thought for 48s" when they are done. Click it to read the manager's story of the run in plain sentences: what it said, what it looked
 * up and which pages it read. An approval card appears under the line when a tool needs the reader's yes. Hosts that want the
 * engineering view pass `inspector` to add a "Technical details" link (task graph, tool latency and cost, the event log).
 * Uses `currentColor` and the host's `--nx-*` tokens, like `AgentTrailView`.
 */
export function RunWorkspaceView({ run, working = false, onCommand, expanded = false, technical: startTech = false, inspector = false, className }: RunWorkspaceViewProps): React.ReactElement | null {
  const [tech, setTech] = React.useState(startTech);
  // Only a live stream is "working". A saved run that never reached an end event was cut off (closed tab, lost connection, server
  // restart): it says so plainly instead of a timer that keeps counting.
  const ended = run?.status === "completed" || run?.status === "failed" || run?.status === "cancelled";
  const running = working && !ended;
  const now = useNow(Boolean(running));
  if (!run || (!run.lastSeq && !working)) return null;
  const progress = summarizeRun(run);
  const start = time(run.startedAt);
  const end = run.endedAt ? time(run.endedAt) : now;
  const elapsed = Number.isFinite(start) ? Math.max(0, end - start) : 0;
  const tools = run.toolOrder.map((id) => run.tools[id]).filter((t): t is RunToolCall => Boolean(t));
  const state = running ? "working" : run.status === "failed" ? "failed" : run.status === "cancelled" ? "stopped" : run.status === "completed" ? "done" : "cut";

  // The story, in time order: what the manager said and what it looked up; then whatever is still under way.
  const timed: Array<{ t: number; i: number; step: ThinkingStep }> = [
    ...run.narration.map((n, i) => ({ t: time(n.at), i, step: { key: `n${n.seq}`, text: n.text, status: "done" as const } })),
    ...tools.map((c, i) => ({ t: time(c.startedAt), i: 1000 + i, step: { key: `t${c.callId}`, text: lookupText(c), status: c.status === "running" ? (running ? "running" as const : "error" as const) : c.status === "failed" ? "error" as const : "done" as const } })),
  ];
  timed.sort((a, b) => (Number.isFinite(a.t) && Number.isFinite(b.t) && a.t !== b.t ? a.t - b.t : a.i - b.i));
  // "Constructing the scene…" is only news until something newer is said: a finished story keeps what was done, not what was starting.
  const steps: ThinkingStep[] = timed.map((x) => x.step).filter((st, i, all) => !(st.text.endsWith("…") && st.status !== "running" && i < all.length - 1));
  // The manager already says what is under way ("Constructing the scene…"); that sentence pulses while it is still running.
  const last = steps[steps.length - 1];
  if (running && progress.running.length && last && last.text.endsWith("…")) steps[steps.length - 1] = { ...last, status: "running" };
  const sources = [...new Map(Object.values(run.nodes).flatMap((n) => n.sources ?? []).map((src) => [src.url, src])).values()];
  if (sources.length) steps.push({ key: "sources", text: `I read ${sources.length} page${sources.length === 1 ? "" : "s"}.`, status: "done", sources });

  const alert = progress.pendingApprovals.length ? (
    <div style={{ display: "grid", gap: 6, margin: "6px 0 2px" }}>
      {progress.pendingApprovals.map((a) => (
        <div key={a.callId} role="alertdialog" aria-label="Approval needed" style={{ padding: "8px 10px", borderRadius: 10, border: "1px solid color-mix(in srgb, var(--nx-primary,#d97757) 55%, transparent)", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ minWidth: 0 }}><strong style={{ fontWeight: 600 }}>Needs your approval:</strong> {a.summary}</span>
          {onCommand ? (
            <span style={{ display: "inline-flex", gap: 6, marginLeft: "auto" }}>
              <button type="button" style={btn} onClick={() => onCommand({ type: "approve", callId: a.callId })}>Approve</button>
              <button type="button" style={{ ...btn, opacity: 0.8 }} onClick={() => onCommand({ type: "reject", callId: a.callId })}>Deny</button>
            </span>
          ) : null}
        </div>
      ))}
    </div>
  ) : null;

  const showInspector = inspector || startTech;
  const footer = (running && onCommand) || showInspector ? (
    <div style={{ display: "grid", gap: 8 }}>
      {running && onCommand ? <button type="button" style={{ ...btn, justifySelf: "start" }} onClick={() => onCommand({ type: "cancel" })} aria-label="Stop the agents">Stop</button> : null}
      {showInspector ? <button type="button" onClick={() => setTech((v) => !v)} aria-expanded={tech} style={linkBtn}>{tech ? "Hide technical details" : "Technical details"}</button> : null}
      {showInspector && tech ? <Inspector run={run} tools={tools} /> : null}
    </div>
  ) : null;

  return <ThinkingDisclosure state={state} elapsedMs={elapsed} steps={steps} expanded={expanded || startTech} alert={alert} footer={footer} rootAttr="data-nx-ws" className={className} />;
}

/** The engineering view: every task node by layer, every tool call with latency, attempts and cost, and the event log. */
function Inspector({ run, tools }: { run: RunState; tools: RunToolCall[] }): React.ReactElement {
  const layers = layerNodes(run);
  return (
    <div style={{ display: "grid", gap: 8, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11.5, opacity: 0.85 }}>
      <div>run <strong>{run.runId}</strong> · {run.status} · seq {run.lastSeq} · {run.artifacts.completed} visuals ({run.artifacts.replaced} corrected, {run.artifacts.removed} removed){run.usage ? ` · ${run.usage.calls ?? "?"} model calls · $${run.usage.usd.toFixed(4)}` : ""}{run.review ? ` · review ${run.review.fixed} fixed/${run.review.removed} removed by ${run.review.by}` : ""}</div>
      {run.plan ? <div>plan: {run.plan.medium} · {run.plan.form} · {run.plan.source}</div> : null}
      {layers.length ? <div>graph: {layers.map((layer) => layer.map((n) => `${n.id}(${n.status}${n.ms !== undefined ? ` ${fmt(n.ms)}` : ""})`).join(" ")).join(" → ")}</div> : null}
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead><tr style={{ textAlign: "left", opacity: 0.6 }}><th>node</th><th>role</th><th>status</th><th>ms</th><th>needs</th><th>detail</th></tr></thead>
        <tbody>
          {run.order.map((id) => run.nodes[id]).filter((n): n is RunNode => Boolean(n)).map((n) => (
            <tr key={n.id}><td>{n.id}</td><td>{n.role ?? ""}</td><td>{n.status}</td><td>{n.ms ?? ""}</td><td>{n.needs.join(", ")}</td><td>{n.detail ?? ""}</td></tr>
          ))}
        </tbody>
      </table>
      {tools.length ? (
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead><tr style={{ textAlign: "left", opacity: 0.6 }}><th>call</th><th>tool</th><th>status</th><th>ms</th><th>tries</th><th>cost</th><th>agent</th></tr></thead>
          <tbody>{tools.map((t) => <tr key={t.callId}><td>{t.callId}</td><td>{t.tool}</td><td>{t.status}</td><td>{t.ms ?? ""}</td><td>{t.attempts ?? ""}</td><td>{t.cost ?? ""}</td><td>{t.agent ?? ""}</td></tr>)}</tbody>
        </table>
      ) : null}
      <ol style={{ margin: 0, padding: 0, listStyle: "none", maxHeight: 180, overflow: "auto" }}>
        {run.log.map((l) => <li key={l.seq}>#{l.seq} {l.type}{l.agent ? ` [${l.agent}]` : ""}{l.summary ? ` — ${l.summary}` : ""}</li>)}
      </ol>
    </div>
  );
}
