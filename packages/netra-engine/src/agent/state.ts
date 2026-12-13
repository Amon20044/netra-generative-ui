import type { RunEvent } from "./events.js";

/**
 * The live workspace as a pure fold over run events: `state = events.reduce(reduceRunEvent, emptyRunState())`.
 * The same reducer runs in the browser (live UI), on a replay after a reconnect, and in tests. It ignores any event whose `seq` it has
 * already applied, so a replayed or duplicated frame never changes the UI twice.
 */
export type RunStatus = "idle" | "running" | "completed" | "failed" | "cancelled";

export interface RunNode {
  id: string;
  label: string;
  role?: string;
  status: "running" | "done" | "failed";
  detail?: string;
  /** Wall-clock milliseconds, reported by the step itself when it finished. */
  ms?: number;
  startedAt?: string;
  endedAt?: string;
  /** Nodes this one waits for. */
  needs: string[];
  /** The swarm / stage that owns this node, when it is a specialist inside one. */
  parent?: string;
  sources?: Array<{ title: string; url: string }>;
}

export interface RunEdge { from: string; to: string }

export interface RunToolCall {
  callId: string;
  tool: string;
  status: "running" | "done" | "failed" | "cached" | "denied";
  summary?: string;
  ms?: number;
  cost?: string;
  repaired?: boolean;
  attempts?: number;
  reason?: string;
  agent?: string;
  /** Short, compacted result summary (never the raw payload). */
  result?: string;
  startedAt?: string;
}

export interface RunApproval {
  callId: string;
  tool: string;
  summary: string;
  status: "pending" | "approved" | "rejected" | "expired";
  requestedAt: string;
  expiresAt?: string;
}

export interface RunNarration { seq: number; at: string; text: string }
export interface RunLogLine { seq: number; at: string; type: string; summary?: string; agent?: string; visibility: "user" | "debug" }

export interface RunState {
  runId?: string;
  status: RunStatus;
  /** Highest seq applied. Send it as `after` to resume. */
  lastSeq: number;
  startedAt?: string;
  endedAt?: string;
  nodes: Record<string, RunNode>;
  order: string[];
  edges: RunEdge[];
  narration: RunNarration[];
  tools: Record<string, RunToolCall>;
  toolOrder: string[];
  approvals: Record<string, RunApproval>;
  plan?: { medium?: string; form?: string; reason?: string; source?: string };
  artifacts: { started: number; completed: number; replaced: number; removed: number };
  review?: { fixed: number; removed: number; by: string; findings: number };
  usage?: { usd: number; calls?: number; inputTokens?: number; outputTokens?: number; model?: string };
  error?: string;
  /** The last events a technical inspector shows (artifact deltas are excluded). */
  log: RunLogLine[];
}

const NARRATION_CAP = 80;
const LOG_CAP = 160;

export const emptyRunState = (): RunState => ({
  status: "idle", lastSeq: 0, nodes: {}, order: [], edges: [], narration: [], tools: {}, toolOrder: [], approvals: {},
  artifacts: { started: 0, completed: 0, replaced: 0, removed: 0 }, log: [],
});

const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function reduceRunEvent(prev: RunState, e: RunEvent): RunState {
  if (e.seq <= prev.lastSeq) return prev;
  const p = e.payload;
  const s: RunState = { ...prev, lastSeq: e.seq, runId: prev.runId ?? e.run_id };
  const visibility = p.visibility ?? "user";

  switch (e.type) {
    case "run.started":
      s.status = "running";
      s.startedAt = e.timestamp;
      break;
    case "plan.created":
      s.plan = { medium: str(p.medium), form: str(p.form), reason: str(p.reason), source: str(p.source) };
      break;
    case "graph.updated": {
      const nodes = Array.isArray(p.nodes) ? (p.nodes as RunNode[]) : [];
      const edges = Array.isArray(p.edges) ? (p.edges as RunEdge[]) : [];
      if (nodes.length) {
        s.nodes = { ...s.nodes };
        s.order = [...s.order];
        for (const n of nodes) {
          if (!s.nodes[n.id]) s.order.push(n.id);
          s.nodes[n.id] = { ...s.nodes[n.id], ...n };
        }
      }
      if (edges.length) {
        const seen = new Set(s.edges.map((x) => `${x.from}>${x.to}`));
        const add = edges.filter((x) => x && typeof x.from === "string" && typeof x.to === "string" && !seen.has(`${x.from}>${x.to}`));
        if (add.length) s.edges = [...s.edges, ...add];
      }
      break;
    }
    case "narration.message": {
      const text = str(p.text) ?? str(p.summary);
      if (text) s.narration = [...s.narration, { seq: e.seq, at: e.timestamp, text }].slice(-NARRATION_CAP);
      break;
    }
    case "tool.started": case "tool.completed": case "tool.failed": case "tool.cached": case "tool.denied": {
      const callId = str(p.call_id);
      if (!callId) break;
      const status: RunToolCall["status"] = e.type === "tool.started" ? "running" : e.type === "tool.completed" ? "done" : e.type === "tool.failed" ? "failed" : e.type === "tool.cached" ? "cached" : "denied";
      const before = s.tools[callId];
      s.tools = { ...s.tools, [callId]: {
        ...before, callId, status, tool: str(p.tool_name) ?? before?.tool ?? "tool",
        summary: str(p.summary) ?? before?.summary, ms: num(p.ms) ?? before?.ms, cost: str(p.cost) ?? before?.cost,
        repaired: p.repaired === true || before?.repaired, attempts: num(p.attempts) ?? before?.attempts,
        reason: str(p.reason) ?? before?.reason, agent: e.source.agent_id ?? before?.agent,
        result: str(p.result) ?? before?.result, startedAt: before?.startedAt ?? e.timestamp,
      } };
      if (!before) s.toolOrder = [...s.toolOrder, callId];
      break;
    }
    case "approval.requested": {
      const callId = str(p.call_id);
      if (callId) s.approvals = { ...s.approvals, [callId]: { callId, tool: str(p.tool_name) ?? "tool", summary: str(p.summary) ?? "A sensitive action", status: "pending", requestedAt: e.timestamp, expiresAt: str(p.expires_at) } };
      break;
    }
    case "approval.resolved": {
      const callId = str(p.call_id);
      const before = callId ? s.approvals[callId] : undefined;
      if (callId && before) s.approvals = { ...s.approvals, [callId]: { ...before, status: (str(p.decision) as RunApproval["status"]) ?? "rejected" } };
      break;
    }
    case "artifact.started": s.artifacts = { ...s.artifacts, started: s.artifacts.started + 1 }; break;
    case "artifact.completed": s.artifacts = { ...s.artifacts, completed: s.artifacts.completed + 1 }; break;
    case "artifact.replaced": s.artifacts = { ...s.artifacts, replaced: s.artifacts.replaced + 1 }; break;
    case "artifact.removed": s.artifacts = { ...s.artifacts, removed: s.artifacts.removed + 1 }; break;
    case "review.completed":
      s.review = { fixed: num(p.fixed) ?? 0, removed: num(p.removed) ?? 0, by: str(p.by) ?? "rules", findings: num(p.findings) ?? 0 };
      break;
    case "usage.reported":
      s.usage = { usd: num(p.usd) ?? 0, calls: num(p.calls), inputTokens: num(p.input_tokens), outputTokens: num(p.output_tokens), model: str(p.model) };
      break;
    case "run.warning": s.error = str(p.summary) ?? s.error; break;
    case "run.completed": s.status = "completed"; s.endedAt = e.timestamp; break;
    case "run.failed": s.status = "failed"; s.endedAt = e.timestamp; s.error = str(p.summary) ?? s.error; break;
    case "run.cancelled": s.status = "cancelled"; s.endedAt = e.timestamp; break;
    default: break;
  }

  // Anything still running when the run ends did not finish: show it honestly.
  if (s.status === "completed" || s.status === "failed" || s.status === "cancelled") {
    if (Object.values(s.nodes).some((n) => n.status === "running")) {
      s.nodes = Object.fromEntries(Object.entries(s.nodes).map(([id, n]) => [id, n.status === "running" ? { ...n, status: s.status === "completed" ? "done" as const : "failed" as const, endedAt: e.timestamp } : n]));
    }
  }

  if (visibility !== "debug" || e.channel === "control") {
    s.log = [...s.log, { seq: e.seq, at: e.timestamp, type: e.type, summary: str(p.summary), agent: e.source.agent_id, visibility }].slice(-LOG_CAP);
  }
  return s;
}

export function foldRunEvents(events: Iterable<RunEvent>, from: RunState = emptyRunState()): RunState {
  let s = from;
  for (const e of events) s = reduceRunEvent(s, e);
  return s;
}

export interface RunProgress {
  done: number;
  total: number;
  running: RunNode[];
  failed: RunNode[];
  pendingApprovals: RunApproval[];
}

/** "5/8 steps", the active tasks and anything waiting for the user. */
export function summarizeRun(state: RunState): RunProgress {
  const nodes = state.order.map((id) => state.nodes[id]).filter((n): n is RunNode => Boolean(n));
  return {
    done: nodes.filter((n) => n.status === "done").length,
    total: nodes.length,
    running: nodes.filter((n) => n.status === "running"),
    failed: nodes.filter((n) => n.status === "failed"),
    pendingApprovals: Object.values(state.approvals).filter((a) => a.status === "pending"),
  };
}

/** Nodes grouped into layers by dependency depth (the live DAG's columns). Cycle-safe. */
export function layerNodes(state: RunState): RunNode[][] {
  const depth = new Map<string, number>();
  const incoming = new Map<string, string[]>();
  for (const id of state.order) incoming.set(id, []);
  for (const e of state.edges) if (incoming.has(e.to) && incoming.has(e.from)) incoming.get(e.to)!.push(e.from);
  const visit = (id: string, stack: Set<string>): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (stack.has(id)) return 0;
    stack.add(id);
    const d = Math.max(-1, ...(incoming.get(id) ?? []).map((from) => visit(from, stack))) + 1;
    stack.delete(id);
    depth.set(id, d);
    return d;
  };
  const layers: RunNode[][] = [];
  for (const id of state.order) {
    const n = state.nodes[id];
    if (!n) continue;
    (layers[visit(id, new Set())] ??= []).push(n);
  }
  return layers.filter(Boolean);
}
