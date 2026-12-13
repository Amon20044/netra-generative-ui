import type { ArtifactStreamEvent, StageEvent } from "../types/stream.js";
import type { StageInfo } from "../types/client.js";
import { formatWorked, narrate } from "../client/narrate.js";
import type { RunChannel, RunEventDraft, RunEventSource, RunPayloadBase } from "./events.js";
import type { ToolEventInfo } from "./gateway.js";

/**
 * Narration is the manager's voice, and it is never invented: every sentence is produced from a real event (a stage started or finished, a
 * tool ran, a visual was corrected) by deterministic templates. No model call, no hidden reasoning, the same text on every replay.
 *  - `milestones` (default): starts of top-level steps, results, failures, repairs, the verdict.
 *  - `all`: also every specialist start and every cache hit.
 *  - `off`: no narration events (the UI still shows the active task and elapsed time).
 */
export interface NarrationOptions {
  level?: "off" | "milestones" | "all";
  /**
   * Rewrite or silence a sentence: return a string to replace it, `null` to drop it, `undefined` to keep it.
   * `cause` is the event type that triggered it (`agent.started`, `tool.failed`, `review.completed`...).
   */
  format?: (sentence: string, info: { cause: string; event: ArtifactStreamEvent | ToolEventInfo; elapsedMs: number }) => string | null | undefined;
}

export interface ProjectorOptions {
  managerId?: string;
  narration?: NarrationOptions | false;
  /** Emit `graph.updated` events (the live DAG). Default true. */
  graph?: boolean;
  now?: () => number;
}

const QUIET_ROLES = new Set(["reviewer", "editor", "repairer", "tester"]);
const clip = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/**
 * Turns the answer stream (and tool calls) into run events: assigns channels, builds the DAG, and writes the manager's narration.
 * Stateful per run; feed it every event in order.
 */
export class RunProjector {
  private readonly manager: string;
  private readonly level: "off" | "milestones" | "all";
  private readonly format: NarrationOptions["format"];
  private readonly graph: boolean;
  private readonly now: () => number;
  private readonly t0: number;
  private readonly running = new Map<string, string>();
  private readonly edges = new Set<string>();
  private readonly announcedRoles = new Set<string>();
  private readonly parallelSeen = new Map<string, number>();
  private lastTop: string | undefined;
  private lastSentence = "";
  private currentStageSource: RunEventSource | undefined;

  constructor(options: ProjectorOptions = {}) {
    this.manager = options.managerId ?? "manager_root";
    this.now = options.now ?? Date.now;
    this.t0 = this.now();
    const n = options.narration;
    this.level = n === false ? "off" : n?.level ?? "milestones";
    this.format = n === false ? undefined : n?.format;
    this.graph = options.graph !== false;
  }

  private src(extra: Partial<RunEventSource> = {}): RunEventSource {
    return { manager_id: this.manager, ...extra };
  }

  private draft(type: string, channel: RunChannel, source: RunEventSource, payload: RunPayloadBase): RunEventDraft {
    return { type, channel, source, payload: { visibility: "user", ...payload } };
  }

  private say(text: string | null | undefined, cause: string, event: ArtifactStreamEvent | ToolEventInfo, minLevel: "milestones" | "all" = "milestones"): RunEventDraft[] {
    if (!text || this.level === "off" || (minLevel === "all" && this.level !== "all")) return [];
    let out: string | null | undefined = text;
    if (this.format) {
      try { out = this.format(text, { cause, event, elapsedMs: this.now() - this.t0 }); } catch { out = text; }
      if (out === undefined) out = text;
    }
    if (!out || out === this.lastSentence) return [];
    this.lastSentence = out;
    return [this.draft("narration.message", "narration", this.src(), { text: out, summary: out, cause })];
  }

  /** The first event of a run. */
  started(extra: Record<string, unknown> = {}): RunEventDraft[] {
    return [this.draft("run.started", "execution", this.src(), { summary: "Run started", ...extra })];
  }

  /** Project one answer-stream event into zero or more run events. */
  project(ev: ArtifactStreamEvent): RunEventDraft[] {
    switch (ev.type) {
      case "mode":
        return [this.draft("mode.selected", "execution", this.src(), { mode: ev.mode, summary: `Answer shape: ${ev.mode}`, visibility: "debug", legacy: ev })];
      case "plan":
        return [this.draft("plan.created", "execution", this.src(), {
          medium: ev.plan.medium, intent: ev.plan.intent, visual: ev.plan.visual, motion: ev.plan.motion, form: ev.plan.form, reason: ev.plan.reason,
          source: ev.plan.source, features: ev.plan.features, summary: `Plan: ${ev.plan.medium}, ${ev.plan.form}`, legacy: ev,
        })];
      case "stage": return this.stage(ev);
      case "template_define":
        return [this.draft("template.defined", "execution", this.src(), { id: ev.id, visibility: "debug", legacy: ev })];
      case "message_start": return [this.draft("message.started", "artifacts", this.src({ agent_id: "composer" }), { message_id: ev.messageId, visibility: "debug", legacy: ev })];
      case "message_delta": return [this.draft("message.delta", "artifacts", this.src({ agent_id: "composer" }), { message_id: ev.messageId, visibility: "debug", legacy: ev })];
      case "message_done": return [this.draft("message.completed", "artifacts", this.src({ agent_id: "composer" }), { message_id: ev.messageId, chars: ev.content.length, summary: `Answer text complete (${ev.content.length} characters)`, visibility: "debug", legacy: ev })];
      case "artifact_start":
        return [this.draft("artifact.started", "artifacts", this.src({ agent_id: this.currentAgent(), task_id: ev.artifactId }), { artifact_id: ev.artifactId, title: ev.title, template: ev.template, summary: `Visual started: ${ev.title}`, legacy: ev })];
      case "artifact_delta":
        return [this.draft("artifact.delta", "artifacts", this.src({ task_id: ev.artifactId }), { artifact_id: ev.artifactId, bytes: ev.delta.length, visibility: "debug", legacy: ev })];
      case "artifact_snapshot":
        return [this.draft("artifact.snapshot", "artifacts", this.src({ task_id: ev.artifactId }), { artifact_id: ev.artifactId, bytes: ev.html.length, visibility: "debug", legacy: ev })];
      case "artifact_done":
        return [this.draft("artifact.completed", "artifacts", this.src({ task_id: ev.artifactId }), { artifact_id: ev.artifactId, bytes: ev.html.length, summary: "Visual complete", legacy: ev })];
      case "artifact_replace":
        return [
          this.draft("artifact.replaced", "artifacts", this.src({ agent_id: "repairer", task_id: ev.artifactId }), { artifact_id: ev.artifactId, revision: ev.revision, reason: ev.reason, summary: `Visual corrected: ${clip(ev.reason, 120)}`, legacy: ev }),
          ...this.say("I fixed something that didn't look right.", "artifact.replaced", ev),
        ];
      case "artifact_remove":
        return [
          this.draft("artifact.removed", "artifacts", this.src({ agent_id: "reviewer", task_id: ev.artifactId }), { artifact_id: ev.artifactId, reason: ev.reason, summary: `Visual removed: ${clip(ev.reason, 120)}`, legacy: ev }),
          ...this.say("I left out a piece that wasn't working.", "artifact.removed", ev),
        ];
      case "scene_build":
        return [this.draft("scene.build", "artifacts", this.src({ agent_id: "builder", task_id: ev.artifactId }), { artifact_id: ev.artifactId, ops: ev.ops.length, visibility: "debug", legacy: ev })];
      case "review": {
        const n = ev.findings.filter((f) => !f.message.startsWith("fixed:")).length;
        const text = ev.fixed || ev.removed
          ? `Looked everything over${ev.fixed ? ` and tidied ${ev.fixed} small thing${ev.fixed === 1 ? "" : "s"}` : ""}${ev.removed ? `${ev.fixed ? "," : ""} left out ${ev.removed} piece${ev.removed === 1 ? "" : "s"} that weren't working` : ""}.`
          : n ? "Looked everything over. A few things could still be better." : "Looked everything over. Everything looks right.";
        return [
          this.draft("review.completed", "execution", this.src({ swarm_id: "review", agent_id: "reviewer" }), { fixed: ev.fixed, removed: ev.removed, by: ev.by, findings: ev.findings.length, items: ev.findings.slice(0, 8).map((f) => ({ rule: f.rule, severity: f.severity, message: clip(f.message, 140) })), summary: text, legacy: ev }),
          ...this.say(text, "review.completed", ev),
        ];
      }
      case "usage":
        return [this.draft("usage.reported", "execution", this.src(), { usd: ev.usd, calls: ev.calls, input_tokens: ev.inputTokens, output_tokens: ev.outputTokens, model: ev.model, summary: `${ev.calls ?? 0} model call${ev.calls === 1 ? "" : "s"}`, visibility: "debug", legacy: ev })];
      case "error":
        return [
          this.draft(ev.recoverable ? "run.warning" : "run.failed", "control", this.src(), { summary: ev.message, recoverable: ev.recoverable, legacy: ev }),
          ...this.say(ev.recoverable ? "Something went wrong, so I kept what was already done." : "I couldn't finish this answer.", "run.error", ev),
        ];
      case "done":
        return [
          ...this.say(`Finished in ${formatWorked(this.now() - this.t0)}.`, "run.completed", ev),
          this.draft("run.completed", "control", this.src(), { summary: "Run completed", elapsed_ms: this.now() - this.t0, legacy: ev }),
        ];
      default:
        return [];
    }
  }

  /** Project a tool-gateway event. */
  tool(info: ToolEventInfo): RunEventDraft[] {
    const type = info.status === "started" ? "tool.started" : info.status === "completed" ? "tool.completed" : info.status === "cached" ? "tool.cached" : info.status === "denied" ? "tool.denied" : "tool.failed";
    const agent = info.agentId ?? this.currentAgent();
    const source = this.src({ ...(agent ? { agent_id: agent } : {}), ...(info.taskId ? { task_id: info.taskId } : this.currentStageSource?.task_id ? { task_id: this.currentStageSource.task_id } : {}), ...(this.currentStageSource?.swarm_id ? { swarm_id: this.currentStageSource.swarm_id } : {}) });
    const line = info.summary ?? info.tool;
    const out = [this.draft(type, "execution", source, {
      call_id: info.callId, tool_name: info.tool, summary: line, ms: info.ms, cost: info.cost, repaired: info.repaired, attempts: info.attempts, reason: info.reason, result: info.result,
    })];
    if (info.status === "started") out.push(...this.say(`${line}…`, type, info));
    else if (info.status === "cached") out.push(...this.say(`${line}: I already had this.`, type, info, "all"));
    else if (info.status === "failed") out.push(...this.say(info.summary ? `${info.summary} didn't work, so I'll carry on without it.` : "One lookup didn't work, so I'll carry on without it.", type, info));
    else if (info.status === "denied") out.push(...this.say(info.reason && /approv/i.test(info.reason) ? "Skipped that step, since it wasn't approved." : "Skipped a step I'm not allowed to take here.", type, info));
    return out;
  }

  /** Control events the registry creates itself. */
  approvalRequested(info: { callId: string; tool: string; summary: string; expiresAt?: string }): RunEventDraft[] {
    return [
      this.draft("approval.requested", "control", this.src(), { call_id: info.callId, tool_name: info.tool, summary: info.summary, expires_at: info.expiresAt }),
      ...this.say(`I need your approval before I ${info.summary.charAt(0).toLowerCase()}${info.summary.slice(1)}.`, "approval.requested", { callId: info.callId, tool: info.tool, status: "started" }),
    ];
  }

  approvalResolved(info: { callId: string; tool: string; decision: "approved" | "rejected" | "expired"; by?: string }): RunEventDraft[] {
    return [this.draft("approval.resolved", "control", this.src(), { call_id: info.callId, tool_name: info.tool, decision: info.decision, by: info.by, summary: `Approval ${info.decision}` })];
  }

  cancelled(reason?: string): RunEventDraft[] {
    return [...this.say("Stopped as you asked. What's done so far is kept.", "run.cancelled", { callId: "", tool: "", status: "denied" }), this.draft("run.cancelled", "control", this.src(), { summary: reason ?? "Cancelled", elapsed_ms: this.now() - this.t0 })];
  }

  failed(message: string): RunEventDraft[] {
    return [this.draft("run.failed", "control", this.src(), { summary: message, elapsed_ms: this.now() - this.t0 })];
  }

  private currentAgent(): string | undefined {
    return this.currentStageSource?.agent_id;
  }

  private stage(ev: StageEvent): RunEventDraft[] {
    const child = ev.id.includes(".");
    const [swarm, ...rest] = ev.id.split(".");
    const agentId = child ? rest.join(".") : ev.role ?? ev.id;
    const source = this.src({ ...(child ? { swarm_id: swarm } : {}), agent_id: agentId, task_id: ev.id });
    const out: RunEventDraft[] = [];
    const type = ev.status === "start" ? "agent.started" : ev.status === "done" ? "agent.completed" : "agent.failed";
    const info: StageInfo = { id: ev.id, label: ev.label, status: ev.status, detail: ev.detail, sources: ev.sources, role: ev.role, from: ev.from, ms: ev.ms };
    if (ev.status === "start") {
      this.currentStageSource = source;
      this.running.set(ev.id, this.nowIso());
    } else {
      this.running.delete(ev.id);
    }
    out.push(this.draft(type, "execution", source, {
      stage_id: ev.id, label: ev.label, role: ev.role, from: ev.from, needs: ev.needs, ms: ev.ms, detail: ev.detail, sources: ev.sources,
      summary: ev.status === "start" ? ev.label : ev.detail ? `${ev.label}: ${ev.detail}` : ev.label, legacy: ev,
    }));

    if (this.graph) {
      const needs = ev.needs?.length ? ev.needs : ev.from && !child ? [ev.from] : ev.from && child ? [ev.from] : [];
      const edges = needs.filter((from) => from !== ev.id).map((from) => ({ from, to: ev.id })).filter((e) => !this.edges.has(`${e.from}>${e.to}`));
      for (const e of edges) this.edges.add(`${e.from}>${e.to}`);
      // The top-level steps form a chain of handoffs; a step with no explicit predecessor follows the one before it.
      if (!child && !needs.length && this.lastTop && this.lastTop !== ev.id && ev.status === "start") {
        const e = { from: this.lastTop, to: ev.id };
        if (!this.edges.has(`${e.from}>${e.to}`)) { this.edges.add(`${e.from}>${e.to}`); edges.push(e); }
      }
      if (!child && ev.status !== "start") this.lastTop = ev.id;
      out.push(this.draft("graph.updated", "execution", source, {
        nodes: [{
          id: ev.id, label: ev.label, role: ev.role, status: ev.status === "start" ? "running" : ev.status === "done" ? "done" : "failed", detail: ev.detail, ms: ev.ms,
          needs: needs, ...(child ? { parent: swarm } : {}), ...(ev.sources?.length ? { sources: ev.sources } : {}),
          ...(ev.status === "start" ? { startedAt: this.nowIso() } : { endedAt: this.nowIso() }),
        }],
        edges, summary: `${ev.label}: ${ev.status === "start" ? "running" : ev.status}`, visibility: "debug",
      }));
    }

    // Narration: only from what really happened.
    const role = ev.role ?? swarm ?? ev.id;
    if (ev.status === "start") {
      if (child) {
        const n = [...this.running.keys()].filter((id) => id.startsWith(`${swarm}.`)).length;
        if (n >= 2 && n > (this.parallelSeen.get(swarm!) ?? 0)) {
          this.parallelSeen.set(swarm!, n);
          out.push(...this.say("Working on a few parts at once.", type, ev));
        }
        out.push(...this.say(narrate(info), type, ev, "all"));
      } else if (QUIET_ROLES.has(role)) {
        if (!this.announcedRoles.has(role)) { this.announcedRoles.add(role); out.push(...this.say(narrate(info), type, ev)); }
      } else {
        out.push(...this.say(narrate(info), type, ev));
      }
    } else if (!(QUIET_ROLES.has(role) && !ev.detail && ev.status === "done")) {
      out.push(...this.say(narrate(info), type, ev));
    }
    return out;
  }

  private nowIso(): string {
    return new Date(this.now()).toISOString();
  }
}
