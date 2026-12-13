import { createArtifactStreamResponse } from "../server/createArtifactStreamResponse.js";
import type { CreateArtifactStreamResponseOptions } from "../types/server.js";
import { RUN_CHANNELS, RUN_EVENT_TYPES, RUN_ID_HEADER, RUN_PROTOCOL_HEADER } from "./events.js";
import { ToolGateway, searchTool, type ScopedToolGateway, type ToolDefinition } from "./gateway.js";
import { MemoryEventLog, type EventLog } from "./log.js";
import { applyModules, MODULE_PRESETS, MODULE_TOGGLES, resolveModules, type AgentModules, type ModulePreset, type ResolvedModules } from "./modules.js";
import type { NarrationOptions } from "./project.js";
import { Run, RunRegistry, type RunCommand } from "./run.js";

export interface DrawingAgentConfig {
  /** A preset or your own switches. Default `full`. */
  modules?: ModulePreset | AgentModules;
  /** Tools every run may use. Pass a gateway you built, or definitions. `web.search` is added per run from the request's `search`. */
  tools?: ToolGateway | ToolDefinition[];
  /** Where events are persisted before they are broadcast. Default: in memory (single process). */
  log?: EventLog;
  /** The manager's narration (or `false`). Overrides `modules.events.narration`. */
  narration?: NarrationOptions | false;
  managerId?: string;
  /** Keep generating after the client disconnects (see `RunRegistryOptions.detached`). Default false. */
  detached?: boolean;
  approvalTimeoutMs?: number;
  keepAliveMs?: number;
  /** Tool gateway limits when `tools` is not a gateway. */
  gateway?: ConstructorParameters<typeof ToolGateway>[0];
}

export interface BeginOptions {
  runId?: string;
  /** Who the run belongs to (a session id). Replays and commands from anyone else are refused. */
  owner?: string;
  /** The request's own signal. */
  signal?: AbortSignal;
  /** Keep generating when the client that started this run disconnects (overrides the agent's `detached` for this run). Use it when the
   * server saves the answer itself, so closing the tab does not lose it. */
  detached?: boolean;
  /** Switches for this run only (use `parseModuleOverrides` on untrusted input). */
  overrides?: AgentModules;
}

/** One run in progress: configure the options, hand over the answer stream, get the run-protocol response. */
export class AgentRun {
  /** Tools this run may call (events, approvals and cancellation are wired in). Use it from your own agents. */
  tools: ScopedToolGateway | undefined;

  constructor(readonly run: Run, readonly modules: ResolvedModules, private readonly gateway: ToolGateway) {}

  get id(): string { return this.run.id; }
  get signal(): AbortSignal { return this.run.signal; }

  /** Apply the modules, route `search` through the gateway and make the run's cancellation reach every model call. */
  configure<T extends Partial<CreateArtifactStreamResponseOptions>>(options: T): T {
    const out = applyModules(options, this.modules) as Partial<CreateArtifactStreamResponseOptions>;
    const extra: ToolDefinition[] = [];
    if (this.modules.tools.enabled && out.search && !this.gateway.has("web.search")) extra.push(searchTool(out.search));
    if (this.modules.tools.enabled) {
      this.tools = this.gateway.fork(extra).scope({
        runId: this.run.id, signal: this.run.signal, principal: this.run.owner, emit: this.run.toolEvent, requestApproval: this.run.requestApproval,
      });
      if (out.search && this.tools.gateway.has("web.search")) out.search = this.tools.searchFn("web.search");
    }
    out.abortSignal = out.abortSignal ? AbortSignal.any([out.abortSignal, this.run.signal]) : this.run.signal;
    return out as T;
  }

  /** Feed the answer stream into the run and return the run-protocol response (SSE, `id:` = seq). */
  stream(answer: Response): Response {
    this.run.attach(answer);
    const headers: Record<string, string> = {};
    answer.headers.forEach((v, k) => { if (!/^(content-type|content-length|cache-control|connection)$/i.test(k)) headers[k] = v; });
    return this.run.stream(0, { origin: true, init: { headers } });
  }
}

/**
 * The drawing agent: an AI agent that does ONE job, turning the data and the question into a drawing (a visual, a 3D scene, a chart), and
 * everything around that job is a module you can switch off: research, specialists, repair, 3D review, intent. Around the existing pipeline it
 * adds the run layer: a persisted, replayable event stream with narration, a live DAG, a tool gateway, cancellation and approvals.
 */
export class DrawingAgent {
  readonly modules: ResolvedModules;
  readonly registry: RunRegistry;
  readonly tools: ToolGateway;
  readonly log: EventLog;
  private readonly config: DrawingAgentConfig;

  constructor(config: DrawingAgentConfig = {}) {
    this.config = config;
    this.modules = resolveModules(config.modules ?? "full", config.narration === undefined ? undefined : { events: { narration: config.narration } });
    this.log = config.log ?? new MemoryEventLog();
    this.tools = config.tools instanceof ToolGateway ? config.tools : new ToolGateway({ ...config.gateway, tools: Array.isArray(config.tools) ? config.tools : config.gateway?.tools });
    this.registry = new RunRegistry({
      log: this.log, managerId: config.managerId, narration: this.modules.events.narration, graph: this.modules.events.graph,
      detached: config.detached, approvalTimeoutMs: config.approvalTimeoutMs, keepAliveMs: config.keepAliveMs,
    });
  }

  /** Start a run. Modules for this run = the agent's modules, then `overrides`. */
  begin(options: BeginOptions = {}): AgentRun {
    const modules = options.overrides ? resolveModules(this.modules as unknown as AgentModules, options.overrides) : this.modules;
    const run = this.registry.start({ runId: options.runId, owner: options.owner, signal: options.signal, detached: options.detached });
    return new AgentRun(run, modules, this.tools);
  }

  /** The common case in one call: configure, generate, stream as a run. */
  respond(options: CreateArtifactStreamResponseOptions, begin: BeginOptions = {}): Response {
    const run = this.begin(begin);
    return run.stream(createArtifactStreamResponse(run.configure(options)));
  }

  /** Resume or replay a run from the event log: `after` is the last `seq` the client saw. `undefined` = unknown run (or not yours). */
  replay(runId: string, afterSeq = 0, owner?: string): Promise<Response | undefined> {
    return this.registry.replay(runId, afterSeq, owner);
  }

  command(runId: string, command: RunCommand, owner?: string): { ok: boolean; error?: string } {
    return this.registry.command(runId, command, owner);
  }

  /** A JSON description of this agent: modules, presets, tools, channels, event types. Safe to serve to a settings screen. */
  describe(): Record<string, unknown> {
    return {
      modules: this.modules,
      presets: Object.keys(MODULE_PRESETS),
      toggles: MODULE_TOGGLES,
      tools: this.tools.list(),
      channels: RUN_CHANNELS,
      events: RUN_EVENT_TYPES,
      protocol: { header: RUN_PROTOCOL_HEADER, runIdHeader: RUN_ID_HEADER, resume: "GET with ?id=<run>&after=<seq>", detached: Boolean(this.config.detached) },
    };
  }
}

export const createDrawingAgent = (config?: DrawingAgentConfig): DrawingAgent => new DrawingAgent(config);

export interface RunRouteOptions {
  agent: DrawingAgent;
  /** Who is asking (a session id from your auth). Runs started with the same `owner` are the only ones this caller can read or command. */
  owner?: (request: Request) => string | undefined | Promise<string | undefined>;
}

/**
 * The control plane as a ready route handler (`GET ?id=&after=` resumes or replays, `POST {id, command}` cancels or answers an approval):
 *
 *     const route = createRunRoute({ agent, owner: (req) => sessionOf(req) });
 *     export const GET = route.GET, POST = route.POST;
 */
export function createRunRoute(options: RunRouteOptions): { GET: (request: Request) => Promise<Response>; POST: (request: Request) => Promise<Response> } {
  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  return {
    async GET(request) {
      const url = new URL(request.url);
      const id = url.searchParams.get("id") ?? "";
      const after = Number(url.searchParams.get("after") ?? request.headers.get("last-event-id") ?? 0);
      if (!/^[\w-]{8,64}$/.test(id)) return json({ error: "Missing run id." }, 400);
      const response = await options.agent.replay(id, Number.isFinite(after) && after > 0 ? Math.floor(after) : 0, await options.owner?.(request));
      return response ?? json({ error: "Unknown run (it may have expired).", code: "unknown_run" }, 404);
    },
    async POST(request) {
      let body: { id?: unknown; command?: { type?: unknown; callId?: unknown; reason?: unknown } } | null = null;
      try { body = await request.json(); } catch { /* handled below */ }
      const id = typeof body?.id === "string" ? body.id : "";
      const c = body?.command;
      const type = c?.type;
      if (!/^[\w-]{8,64}$/.test(id) || (type !== "cancel" && type !== "approve" && type !== "reject")) return json({ error: "Send {id, command: {type: cancel | approve | reject}}." }, 400);
      const callId = typeof c?.callId === "string" ? c.callId.slice(0, 80) : "";
      if (type !== "cancel" && !callId) return json({ error: "An approval needs callId." }, 400);
      const command: RunCommand = type === "cancel" ? { type, reason: typeof c?.reason === "string" ? c.reason.slice(0, 120) : undefined } : { type, callId };
      const result = options.agent.command(id, command, await options.owner?.(request));
      return json(result, result.ok ? 200 : 404);
    },
  };
}
