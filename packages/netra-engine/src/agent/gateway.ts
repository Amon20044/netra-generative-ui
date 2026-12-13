import { runWithDeadline } from "../utils/deadline.js";
import type { SearchFn, SearchResult } from "../pipeline/types.js";
import { checkSchema, type JsonSchema, type SchemaRepair } from "./schema.js";

/**
 * The Tool Gateway: ONE place every tool call goes through, so agents never hold raw access to tools.
 * Discovery (only the tools relevant to a task) · schema validation with bounded repair · authorization and approvals · rate limits ·
 * timeouts and retries · caching and in-flight de-duplication · controlled parallelism · cost-aware routing · result compaction · events.
 */
export type ToolCost = "free" | "cheap" | "expensive";

export interface ToolContext {
  callId: string;
  tool: string;
  runId?: string;
  /** Cancelled when the run is cancelled, the call times out, or the caller aborts. */
  signal: AbortSignal;
  agentId?: string;
  taskId?: string;
}

export interface ToolDefinition<I = any, O = any> {
  /** Dotted, stable id, e.g. `web.search`. */
  name: string;
  /** What it does, in one line: agents and the discovery ranker read this. */
  description: string;
  /** Capability tags used by discovery and routing: `search`, `read`, `write`, `browse`, `code`... */
  capabilities?: string[];
  inputSchema: JsonSchema;
  run: (input: I, ctx: ToolContext) => O | Promise<O>;
  /** A bounded model-backed repair when deterministic repair is not enough. Return the corrected input. */
  repair?: (input: unknown, errors: string[], ctx: { tool: string; signal: AbortSignal }) => unknown | Promise<unknown>;
  /** One line shown to the user while it runs: "Searching for X". */
  summarize?: (input: I) => string;
  /** Turn a large output into a small one for the model and the UI. The full output is kept behind a reference. */
  compact?: (output: O) => { summary?: string; value?: unknown };
  /** Reads only (default true): can run in parallel, be cached and de-duplicated. Writes run one at a time and never retry unless idempotent. */
  readOnly?: boolean;
  cost?: ToolCost;
  timeoutMs?: number;
  retries?: number;
  /** `shared` caches across runs (public data only). Default: the cache is private to the run/principal. */
  cache?: { ttlMs: number; key?: (input: I) => string; shared?: boolean } | false;
  rateLimit?: { max: number; perMs: number };
  /** Ask the user first. `true` always; a function decides per call. Without an approval handler the call is denied. */
  approval?: boolean | ((input: I) => boolean);
  /** Per-call authorization at the tool boundary (not trusting the agent's session). Return true, false or a reason string. */
  authorize?: (call: { input: I; session: ToolSession }) => boolean | string | Promise<boolean | string>;
  /** Writes with the same key are executed once and the first result returned. */
  idempotencyKey?: (input: I) => string;
}

export interface ToolEventInfo {
  callId: string;
  tool: string;
  status: "started" | "completed" | "failed" | "cached" | "denied";
  summary?: string;
  ms?: number;
  cost?: ToolCost;
  repaired?: boolean;
  attempts?: number;
  reason?: string;
  /** Compact result line, never the raw output. */
  result?: string;
  agentId?: string;
  taskId?: string;
}

export interface ApprovalRequest { callId: string; tool: string; summary: string }

/** Who is calling and where the events go. Created per run. */
export interface ToolSession {
  runId?: string;
  signal?: AbortSignal;
  /** Only these tools are visible and callable (the task's capability scope). Omit for all. */
  allow?: string[];
  /** Whoever the call is made for; caches and rate limits are separated by it. */
  principal?: string;
  agentId?: string;
  taskId?: string;
  emit?: (event: ToolEventInfo) => void;
  requestApproval?: (request: ApprovalRequest) => Promise<boolean>;
}

export type ToolErrorCode = "unknown_tool" | "invalid_input" | "unauthorized" | "approval_denied" | "rate_limited" | "timeout" | "cancelled" | "failed";

export type ToolResult<T = unknown> =
  | { ok: true; callId: string; tool: string; value: T; summary: string; cached: boolean; ms: number; repaired: boolean; attempts: number; ref?: string; truncated: boolean }
  | { ok: false; callId: string; tool: string; code: ToolErrorCode; error: string; ms: number };

export interface ToolDescriptor {
  name: string;
  description: string;
  capabilities: string[];
  cost: ToolCost;
  readOnly: boolean;
  needsApproval: boolean;
  inputSchema: JsonSchema;
}

export interface ToolGatewayOptions {
  tools?: ToolDefinition[];
  /** Calls running at once across the gateway. Default 4. */
  concurrency?: number;
  /** Largest result (characters of JSON) handed back inline. Larger ones are compacted and stored behind `ref`. Default 6000. */
  maxResultChars?: number;
  /** Bounded model-repair attempts after deterministic repair. Default 1. */
  maxRepairs?: number;
  /** How long a stored full result stays fetchable (ms). Default 15 minutes. */
  refTtlMs?: number;
  now?: () => number;
  /** Runs for every call before the tool's own `authorize`. */
  authorize?: (call: { tool: ToolDefinition; input: unknown; session: ToolSession }) => boolean | string | Promise<boolean | string>;
}

const COST_RANK: Record<ToolCost, number> = { free: 0, cheap: 1, expensive: 2 };
const tokens = (s: string): string[] => s.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 1);
let callCounter = 0;
const newCallId = (): string => `call_${(++callCounter).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

class Semaphore {
  private active = 0;
  private waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}
  async acquire(signal?: AbortSignal): Promise<() => void> {
    while (this.active >= this.limit) {
      await new Promise<void>((resolve, reject) => {
        const wake = () => { signal?.removeEventListener("abort", onAbort); resolve(); };
        const onAbort = () => { this.waiting = this.waiting.filter((w) => w !== wake); reject(signal?.reason ?? new Error("aborted")); };
        signal?.addEventListener("abort", onAbort, { once: true });
        this.waiting.push(wake);
      });
    }
    this.active++;
    let released = false;
    return () => { if (!released) { released = true; this.active--; this.waiting.shift()?.(); } };
  }
}

export class ToolGateway {
  private readonly tools = new Map<string, ToolDefinition>();
  private readonly gate: Semaphore;
  private readonly cache = new Map<string, { at: number; ttl: number; value: ToolResult & { ok: true } }>();
  private readonly inflight = new Map<string, Promise<ToolResult>>();
  private readonly windows = new Map<string, number[]>();
  private readonly refs = new Map<string, { at: number; value: unknown }>();
  private readonly idem = new Map<string, { at: number; result: ToolResult }>();
  private readonly now: () => number;

  constructor(private readonly options: ToolGatewayOptions = {}) {
    this.gate = new Semaphore(Math.max(1, options.concurrency ?? 4));
    this.now = options.now ?? Date.now;
    for (const t of options.tools ?? []) this.register(t);
  }

  register(tool: ToolDefinition): this {
    if (!/^[a-z][\w.-]{0,63}$/i.test(tool.name)) throw new Error(`Invalid tool name "${tool.name}"`);
    this.tools.set(tool.name, tool);
    return this;
  }

  unregister(name: string): boolean { return this.tools.delete(name); }
  has(name: string): boolean { return this.tools.has(name); }

  /** Everything registered, as plain descriptors (for docs, UIs and prompts). */
  list(allow?: string[]): ToolDescriptor[] {
    return [...this.tools.values()].filter((t) => !allow || allow.includes(t.name)).map(describe);
  }

  /**
   * Dynamic discovery: the few tools relevant to a task, ranked by capability match, word overlap with the request, then cost.
   * Give agents these instead of every tool definition.
   */
  discover(request: string | { capability?: string; query?: string; limit?: number; allow?: string[]; maxCost?: ToolCost }): ToolDescriptor[] {
    const r = typeof request === "string" ? { query: request } : request;
    const q = new Set(tokens(r.query ?? ""));
    const scored = [...this.tools.values()]
      .filter((t) => (!r.allow || r.allow.includes(t.name)) && (!r.maxCost || COST_RANK[t.cost ?? "cheap"] <= COST_RANK[r.maxCost]))
      .map((t) => {
        const caps = t.capabilities ?? [];
        let score = r.capability ? (caps.includes(r.capability) ? 10 : 0) : 0;
        for (const w of tokens(`${t.name} ${t.description} ${caps.join(" ")}`)) if (q.has(w)) score += 1;
        return { t, score };
      })
      .filter((x) => (r.capability || q.size ? x.score > 0 : true))
      .sort((a, b) => b.score - a.score || COST_RANK[a.t.cost ?? "cheap"] - COST_RANK[b.t.cost ?? "cheap"] || a.t.name.localeCompare(b.t.name));
    return scored.slice(0, r.limit ?? 5).map((x) => describe(x.t));
  }

  /** A compact text block of tool descriptors to put in an agent's prompt. */
  describeForPrompt(descriptors: ToolDescriptor[]): string {
    return descriptors.map((d) => `- ${d.name}: ${d.description} args=${JSON.stringify(Object.keys(d.inputSchema.properties ?? {}))}${d.needsApproval ? " (needs approval)" : ""}`).join("\n");
  }

  /** The full output behind a `ref` returned by a compacted result (until it expires). */
  fetchRef(ref: string): unknown {
    const hit = this.refs.get(ref);
    if (!hit) return undefined;
    if (this.now() - hit.at > (this.options.refTtlMs ?? 15 * 60_000)) { this.refs.delete(ref); return undefined; }
    return hit.value;
  }

  /**
   * A gateway with extra tools that exist only for one run (e.g. a request-bound search function). Caches, rate limits, stored results and
   * the concurrency limit are shared with the parent, so a fork costs nothing and still benefits from earlier calls.
   */
  fork(extra: ToolDefinition[] = []): ToolGateway {
    const child = Object.create(this) as ToolGateway;
    (child as unknown as { tools: Map<string, ToolDefinition> }).tools = new Map([...this.tools, ...extra.map((t): [string, ToolDefinition] => [t.name, t])]);
    return child;
  }

  /** Bind a gateway to one run: events go to the run, approvals go to its user, calls are cancelled with it. */
  scope(session: ToolSession): ScopedToolGateway {
    return new ScopedToolGateway(this, session);
  }

  /** Call one tool. Never throws: a failure is a typed result. */
  async call(name: string, input: unknown, session: ToolSession = {}): Promise<ToolResult> {
    const t0 = this.now();
    const callId = newCallId();
    const tool = this.tools.get(name);
    const fail = (code: ToolErrorCode, error: string, status: ToolEventInfo["status"] = "failed", extra: Partial<ToolEventInfo> = {}): ToolResult => {
      const ms = this.now() - t0;
      session.emit?.({ callId, tool: name, status, reason: error, ms, summary: tool?.summarize ? safeSummary(tool, input) : undefined, cost: tool?.cost, agentId: session.agentId, taskId: session.taskId, ...extra });
      return { ok: false, callId, tool: name, code, error, ms };
    };
    if (!tool || (session.allow && !session.allow.includes(name))) return fail("unknown_tool", `No tool "${name}" is available to this task`, "denied");
    if (session.signal?.aborted) return fail("cancelled", "The run was cancelled");

    // 1. Validate, deterministically repair, then (bounded) ask the tool's own repair hook.
    let args: unknown = input;
    let repairs: SchemaRepair[] = [];
    let checked = checkSchema(tool.inputSchema, args, { repair: true });
    repairs = checked.repairs;
    args = checked.value;
    for (let attempt = 0; !checked.ok && tool.repair && attempt < (this.options.maxRepairs ?? 1); attempt++) {
      try {
        args = await runWithDeadline((signal) => tool.repair!(args, checked.errors, { tool: name, signal }), 4000, `${name} repair`, session.signal);
        checked = checkSchema(tool.inputSchema, args, { repair: true });
        repairs = [...repairs, ...checked.repairs, { path: "$", change: "repaired by the tool's repair hook" }];
        args = checked.value;
      } catch { break; }
    }
    if (!checked.ok) return fail("invalid_input", `Invalid arguments: ${checked.errors.slice(0, 4).join("; ")}`, "denied");
    const repaired = repairs.length > 0;
    const summary = safeSummary(tool, args) ?? `Calling ${name}`;

    // 2. Authorization at the tool boundary, then the user's approval for sensitive actions.
    try {
      const allowed = await this.options.authorize?.({ tool, input: args, session });
      if (allowed === false || typeof allowed === "string") return fail("unauthorized", typeof allowed === "string" ? allowed : "Not authorized", "denied");
      const own = await tool.authorize?.({ input: args, session });
      if (own === false || typeof own === "string") return fail("unauthorized", typeof own === "string" ? own : "Not authorized", "denied");
    } catch (error) {
      return fail("unauthorized", error instanceof Error ? error.message : "Authorization failed", "denied");
    }
    const needsApproval = typeof tool.approval === "function" ? tool.approval(args as never) : tool.approval === true;
    if (needsApproval) {
      const ok = session.requestApproval ? await session.requestApproval({ callId, tool: name, summary }).catch(() => false) : false;
      if (!ok) return fail("approval_denied", session.requestApproval ? "The user did not approve this action" : "This action needs approval and no approval handler is connected", "denied");
    }

    // 3. Rate limit.
    if (tool.rateLimit) {
      const key = `${name}|${session.principal ?? session.runId ?? ""}`;
      const t = this.now();
      const recent = (this.windows.get(key) ?? []).filter((x) => t - x < tool.rateLimit!.perMs);
      if (recent.length >= tool.rateLimit.max) { this.windows.set(key, recent); return fail("rate_limited", `Rate limit: ${tool.rateLimit.max} calls per ${Math.round(tool.rateLimit.perMs / 1000)}s`, "denied"); }
      recent.push(t);
      this.windows.set(key, recent);
    }

    // 4. Cache and in-flight de-duplication (reads), or idempotency (writes).
    const readOnly = tool.readOnly !== false;
    const scopeKey = tool.cache && tool.cache.shared ? "*" : (session.principal ?? session.runId ?? "");
    const argKey = tool.cache && tool.cache.key ? tool.cache.key(args as never) : stable(args);
    const cacheKey = `${name}|${scopeKey}|${argKey}`;
    if (readOnly && tool.cache) {
      const hit = this.cache.get(cacheKey);
      if (hit && this.now() - hit.at < hit.ttl) {
        session.emit?.({ callId, tool: name, status: "cached", summary, cost: "free", ms: 0, result: hit.value.summary, agentId: session.agentId, taskId: session.taskId });
        return { ...hit.value, callId, cached: true, ms: 0 };
      }
      const pending = this.inflight.get(cacheKey);
      if (pending) return pending.then((r) => (r.ok ? { ...r, callId, cached: true } : r));
    }
    let idemKey: string | undefined;
    if (!readOnly && tool.idempotencyKey) {
      idemKey = `${name}|${session.principal ?? session.runId ?? ""}|${tool.idempotencyKey(args as never)}`;
      const done = this.idem.get(idemKey);
      if (done && this.now() - done.at < 10 * 60_000) return { ...done.result, callId } as ToolResult;
    }

    const exec = this.execute(tool, args, session, callId, summary, repaired, t0);
    if (readOnly && tool.cache) {
      this.inflight.set(cacheKey, exec);
      const result = await exec.finally(() => this.inflight.delete(cacheKey));
      if (result.ok) this.cache.set(cacheKey, { at: this.now(), ttl: tool.cache.ttlMs, value: result });
      this.trim();
      return result;
    }
    const result = await exec;
    if (idemKey && result.ok) this.idem.set(idemKey, { at: this.now(), result });
    return result;
  }

  /** Several calls with controlled concurrency. Reads run in parallel (up to the gateway limit); writes run one after another, in order. */
  async callMany(calls: Array<{ name: string; input: unknown }>, session: ToolSession = {}): Promise<ToolResult[]> {
    const results: ToolResult[] = new Array(calls.length);
    const reads: Array<Promise<void>> = [];
    let writes: Promise<void> = Promise.resolve();
    calls.forEach((c, i) => {
      const run = async () => { results[i] = await this.call(c.name, c.input, session); };
      if (this.tools.get(c.name)?.readOnly === false) writes = writes.then(run);
      else reads.push(run());
    });
    await Promise.all([...reads, writes]);
    return results;
  }

  /**
   * Cost-aware routing: try the tools that offer a capability from the cheapest to the most expensive, and fall back to the next one when a
   * call fails. A cached answer from any candidate wins before anything is executed.
   */
  async route(capability: string, input: unknown, session: ToolSession = {}): Promise<ToolResult> {
    const candidates = this.discover({ capability, allow: session.allow, limit: 8 }).filter((d) => d.capabilities.includes(capability));
    candidates.sort((a, b) => COST_RANK[a.cost] - COST_RANK[b.cost]);
    let last: ToolResult | undefined;
    for (const c of candidates) {
      const r = await this.call(c.name, input, session);
      if (r.ok) return r;
      last = r;
      if (r.code === "cancelled" || r.code === "unauthorized" || r.code === "approval_denied") break;
    }
    return last ?? { ok: false, callId: newCallId(), tool: capability, code: "unknown_tool", error: `No tool offers "${capability}"`, ms: 0 };
  }

  private async execute(tool: ToolDefinition, args: unknown, session: ToolSession, callId: string, summary: string, repaired: boolean, t0: number): Promise<ToolResult> {
    const name = tool.name;
    const base = { callId, tool: name, summary, cost: tool.cost, repaired, agentId: session.agentId, taskId: session.taskId };
    let release: (() => void) | undefined;
    try {
      release = await this.gate.acquire(session.signal);
    } catch {
      return { ok: false, callId, tool: name, code: "cancelled", error: "The run was cancelled", ms: this.now() - t0 };
    }
    try {
      session.emit?.({ ...base, status: "started" });
      const retries = tool.retries ?? (tool.readOnly === false ? 0 : 1);
      let attempts = 0;
      let lastError: unknown;
      for (; attempts <= retries; ) {
        attempts++;
        try {
          const out = await runWithDeadline((signal) => tool.run(args as never, { callId, tool: name, runId: session.runId, signal, agentId: session.agentId, taskId: session.taskId }), tool.timeoutMs ?? 15_000, name, session.signal);
          const compacted = this.compact(tool, out);
          const ms = this.now() - t0;
          session.emit?.({ ...base, status: "completed", ms, attempts, result: compacted.summary });
          return { ok: true, callId, tool: name, value: compacted.value, summary: compacted.summary, cached: false, ms, repaired, attempts, ...(compacted.ref ? { ref: compacted.ref } : {}), truncated: compacted.truncated };
        } catch (error) {
          lastError = error;
          if (session.signal?.aborted) break;
          if (/timed out/i.test(error instanceof Error ? error.message : "")) break;
          if (attempts <= retries) await new Promise((r) => setTimeout(r, Math.min(400, 80 * attempts)));
        }
      }
      const message = lastError instanceof Error ? lastError.message : String(lastError);
      const cancelled = session.signal?.aborted === true;
      const timedOut = /timed out/i.test(message);
      const ms = this.now() - t0;
      session.emit?.({ ...base, status: "failed", ms, attempts, reason: message.slice(0, 160) });
      return { ok: false, callId, tool: name, code: cancelled ? "cancelled" : timedOut ? "timeout" : "failed", error: message.slice(0, 300), ms };
    } finally {
      release?.();
    }
  }

  private compact(tool: ToolDefinition, out: unknown): { value: unknown; summary: string; ref?: string; truncated: boolean } {
    const max = this.options.maxResultChars ?? 6000;
    const custom = tool.compact?.(out);
    const value = custom && "value" in custom ? custom.value : out;
    const json = safeJson(value);
    if (json.length <= max) return { value, summary: custom?.summary ?? defaultSummary(value), truncated: false };
    const ref = `ref_${this.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    this.refs.set(ref, { at: this.now(), value: out });
    let inline: unknown;
    if (Array.isArray(value)) {
      const keep: unknown[] = [];
      let size = 2;
      for (const item of value) { const n = safeJson(item).length + 1; if (size + n > max) break; keep.push(item); size += n; }
      inline = keep;
    } else if (typeof value === "string") inline = `${value.slice(0, max)}…`;
    else inline = { truncated: true, preview: `${json.slice(0, max)}…` };
    return { value: inline, summary: custom?.summary ?? `${defaultSummary(value)} (shortened; full result at ${ref})`, ref, truncated: true };
  }

  private trim(): void {
    const t = this.now();
    if (this.cache.size > 400) for (const [k, v] of this.cache) if (t - v.at > v.ttl) this.cache.delete(k);
    while (this.cache.size > 400) { const k = this.cache.keys().next().value as string | undefined; if (!k) break; this.cache.delete(k); }
    if (this.refs.size > 200) { const k = this.refs.keys().next().value as string | undefined; if (k) this.refs.delete(k); }
  }
}

/** A gateway bound to one run's session. */
export class ScopedToolGateway {
  constructor(readonly gateway: ToolGateway, readonly session: ToolSession) {}
  call(name: string, input: unknown, extra?: Partial<ToolSession>): Promise<ToolResult> { return this.gateway.call(name, input, { ...this.session, ...extra }); }
  callMany(calls: Array<{ name: string; input: unknown }>, extra?: Partial<ToolSession>): Promise<ToolResult[]> { return this.gateway.callMany(calls, { ...this.session, ...extra }); }
  route(capability: string, input: unknown, extra?: Partial<ToolSession>): Promise<ToolResult> { return this.gateway.route(capability, input, { ...this.session, ...extra }); }
  discover(request: Parameters<ToolGateway["discover"]>[0]): ToolDescriptor[] {
    const r = typeof request === "string" ? { query: request } : request;
    return this.gateway.discover({ ...r, allow: r.allow ?? this.session.allow });
  }
  /** The tool as a plain `SearchFn`, so the research stage and agents use it without knowing the gateway exists. Throws on failure (a stage skips). */
  searchFn(name = "web.search"): SearchFn {
    return async (query, options) => {
      const r = await this.call(name, { query, ...(options?.limit ? { limit: options.limit } : {}) });
      if (!r.ok) throw new Error(r.error);
      return r.value as SearchResult[];
    };
  }
}

function describe(t: ToolDefinition): ToolDescriptor {
  return { name: t.name, description: t.description, capabilities: t.capabilities ?? [], cost: t.cost ?? "cheap", readOnly: t.readOnly !== false, needsApproval: Boolean(t.approval), inputSchema: t.inputSchema };
}

function safeSummary(tool: ToolDefinition, input: unknown): string | undefined {
  try { return tool.summarize?.(input as never); } catch { return undefined; }
}

function safeJson(v: unknown): string {
  try { return JSON.stringify(v) ?? ""; } catch { return ""; }
}

function defaultSummary(v: unknown): string {
  if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? "" : "s"}`;
  if (typeof v === "string") return `${v.length} characters`;
  if (v && typeof v === "object") return `${Object.keys(v).length} fields`;
  return String(v);
}

/** Key-order-independent JSON, for cache keys. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

/** Wrap any `SearchFn` as the `web.search` tool: validated, cached (public data, shared), compacted, shown live. */
export function searchTool(search: SearchFn, options: { name?: string; cost?: ToolCost; ttlMs?: number; timeoutMs?: number } = {}): ToolDefinition<{ query: string; limit?: number }, SearchResult[]> {
  return {
    name: options.name ?? "web.search",
    description: "Search the web (sources with titles, urls and snippets) to learn how something real works.",
    capabilities: ["search", "web", "read", "research"],
    inputSchema: { type: "object", required: ["query"], additionalProperties: false, properties: { query: { type: "string", minLength: 2, maxLength: 300 }, limit: { type: "integer", minimum: 1, maximum: 10, default: 5 } } },
    readOnly: true,
    cost: options.cost ?? "cheap",
    timeoutMs: options.timeoutMs ?? 9000,
    retries: 1,
    cache: { ttlMs: options.ttlMs ?? 10 * 60_000, shared: true },
    summarize: (i) => `Searching for “${i.query.length > 70 ? `${i.query.slice(0, 69)}…` : i.query}”`,
    run: async (i, ctx) => [...(await search(i.query, { limit: i.limit, signal: ctx.signal }))],
    compact: (out) => ({ summary: `${out.length} source${out.length === 1 ? "" : "s"}`, value: out.map((r) => ({ ...r, snippet: r.snippet.slice(0, 500), ...(r.content ? { content: r.content.slice(0, 1500) } : {}) })) }),
  };
}
