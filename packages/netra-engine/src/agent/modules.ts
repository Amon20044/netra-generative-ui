import type { CreateArtifactStreamResponseOptions } from "../types/server.js";
import type { NarrationOptions } from "./project.js";

/**
 * Every capability of the drawing agent is a module with an ON/OFF switch, so one package can be a full research-and-repair agent or a
 * thin renderer. A module that is OFF is removed from the pipeline (no events, no cost); a module that is ON uses the host's own settings
 * for it (your `search`, your `planner`, your `agents`).
 *
 *   director         the intent engine: a model's judgement on top of the free rules planner
 *   research         web research before writing (needs a `search` function)
 *   swarm            specialist agents run in dependency waves (your `agents`)
 *   build3d          3D generation at all (off = no 3D rules in the prompt), the parallel modeler and the reference photo
 *   visualGuarantee  when the answer has no visual, one extra pass adds it
 *   repair           the harness: check every visual, fix, replace or remove (see `RepairModule`)
 *   tools            route `search` through the tool gateway (validation, cache, limits, live tool events)
 *   design           the design director: a brief that designs the interface before the writer builds it
 */
export interface RepairModule {
  /** Run the review rules at all. OFF = no checking and no repair (visuals are shown as generated). */
  rules?: boolean;
  /** The rules' own deterministic fixes (no model). */
  deterministic?: boolean;
  /** A model rewrites what the rules could not fix; accepted only if it scores strictly better. */
  model?: boolean;
  /** Delete a visual that is empty or broken beyond repair instead of showing it broken. */
  remove?: boolean;
  /** Rounds of measured 3D geometry review (0 = off). */
  geometry?: number;
  /** At most this many visuals get a model repair per answer. */
  maxModelRepairs?: number;
  /** Deadline of one model repair (ms). */
  timeoutMs?: number;
}

export interface AgentModules {
  director?: { model?: boolean };
  research?: { enabled?: boolean };
  swarm?: { enabled?: boolean };
  build3d?: { enabled?: boolean; parallel?: boolean; referenceImages?: boolean };
  visualGuarantee?: { enabled?: boolean };
  /** `true`/`false` switch the whole harness; an object tunes it. */
  repair?: boolean | RepairModule;
  tools?: { enabled?: boolean };
  /** The design director (an enhancer call before writing). ON uses the host's `designer` setting, or `generateText` when the host left it unset. */
  design?: { enabled?: boolean };
  /** Narration is the manager's voice (see `NarrationOptions`); the graph is the live DAG. */
  events?: { narration?: NarrationOptions | false; graph?: boolean };
}

export interface ResolvedModules {
  director: { model: boolean };
  research: { enabled: boolean };
  swarm: { enabled: boolean };
  build3d: { enabled: boolean; parallel: boolean; referenceImages: boolean };
  visualGuarantee: { enabled: boolean };
  repair: Required<RepairModule>;
  tools: { enabled: boolean };
  design: { enabled: boolean };
  events: { narration: NarrationOptions | false; graph: boolean };
}

export type ModulePreset = "full" | "balanced" | "fast" | "off";

const FULL: ResolvedModules = {
  director: { model: true },
  research: { enabled: true },
  swarm: { enabled: true },
  build3d: { enabled: true, parallel: true, referenceImages: true },
  visualGuarantee: { enabled: true },
  repair: { rules: true, deterministic: true, model: true, remove: true, geometry: 2, maxModelRepairs: 2, timeoutMs: 25_000 },
  tools: { enabled: true },
  design: { enabled: true },
  events: { narration: {}, graph: true },
};

/**
 * - `full`: everything on (the behaviour before modules existed).
 * - `balanced`: repairs on, no reference photo, at most one geometry review.
 * - `fast`: free checks only: rules and deterministic fixes. No research, no model repair, no 3D review, no model intent.
 * - `off`: only drawing. Nothing researches, reviews, repairs or adds visuals.
 */
export const MODULE_PRESETS: Record<ModulePreset, ResolvedModules> = {
  full: FULL,
  balanced: { ...FULL, build3d: { enabled: true, parallel: true, referenceImages: false }, repair: { ...FULL.repair, geometry: 1 } },
  fast: {
    ...FULL,
    director: { model: false }, research: { enabled: false }, swarm: { enabled: false },
    build3d: { enabled: true, parallel: false, referenceImages: false }, visualGuarantee: { enabled: false }, design: { enabled: false },
    repair: { ...FULL.repair, model: false, geometry: 0 },
  },
  off: {
    ...FULL,
    director: { model: false }, research: { enabled: false }, swarm: { enabled: false },
    build3d: { enabled: true, parallel: false, referenceImages: false }, visualGuarantee: { enabled: false }, design: { enabled: false },
    repair: { ...FULL.repair, rules: false, deterministic: false, model: false, remove: false, geometry: 0 },
  },
};

const normalizeRepair = (r: AgentModules["repair"]): RepairModule | undefined =>
  r === undefined ? undefined : r === true ? { rules: true } : r === false ? { rules: false, deterministic: false, model: false, remove: false, geometry: 0 } : r;

/** Merge layers left to right over a preset: later layers win. Unknown or `undefined` fields are ignored. */
export function resolveModules(base: ModulePreset | AgentModules = "full", ...layers: Array<AgentModules | undefined>): ResolvedModules {
  let out: ResolvedModules = typeof base === "string" ? clone(MODULE_PRESETS[base] ?? FULL) : mergeOne(clone(FULL), base);
  for (const layer of layers) if (layer) out = mergeOne(out, layer);
  return out;
}

const clone = (m: ResolvedModules): ResolvedModules => ({
  director: { ...m.director }, research: { ...m.research }, swarm: { ...m.swarm }, build3d: { ...m.build3d }, visualGuarantee: { ...m.visualGuarantee },
  repair: { ...m.repair }, tools: { ...m.tools }, design: { ...m.design }, events: { narration: m.events.narration === false ? false : { ...m.events.narration }, graph: m.events.graph },
});

function mergeOne(m: ResolvedModules, l: AgentModules): ResolvedModules {
  const b = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  const repair = normalizeRepair(l.repair);
  return {
    director: { model: b(l.director?.model, m.director.model) },
    research: { enabled: b(l.research?.enabled, m.research.enabled) },
    swarm: { enabled: b(l.swarm?.enabled, m.swarm.enabled) },
    build3d: { enabled: b(l.build3d?.enabled, m.build3d.enabled), parallel: b(l.build3d?.parallel, m.build3d.parallel), referenceImages: b(l.build3d?.referenceImages, m.build3d.referenceImages) },
    visualGuarantee: { enabled: b(l.visualGuarantee?.enabled, m.visualGuarantee.enabled) },
    repair: {
      rules: b(repair?.rules, m.repair.rules),
      deterministic: b(repair?.deterministic, m.repair.deterministic),
      model: b(repair?.model, m.repair.model),
      remove: b(repair?.remove, m.repair.remove),
      geometry: typeof repair?.geometry === "number" ? Math.max(0, Math.min(30, Math.floor(repair.geometry))) : m.repair.geometry,
      maxModelRepairs: typeof repair?.maxModelRepairs === "number" ? Math.max(0, Math.min(6, Math.floor(repair.maxModelRepairs))) : m.repair.maxModelRepairs,
      timeoutMs: typeof repair?.timeoutMs === "number" ? Math.max(1000, Math.min(120_000, Math.floor(repair.timeoutMs))) : m.repair.timeoutMs,
    },
    tools: { enabled: b(l.tools?.enabled, m.tools.enabled) },
    design: { enabled: b(l.design?.enabled, m.design.enabled) },
    events: {
      narration: l.events && "narration" in l.events && l.events.narration !== undefined ? l.events.narration : m.events.narration,
      graph: b(l.events?.graph, m.events.graph),
    },
  };
}

/**
 * Read untrusted overrides (a request body) into modules. Only known switches, only booleans and bounded integers; `allow` limits which
 * top-level modules a request may touch (default: all but `events`). Returns `undefined` when nothing valid was sent.
 */
export function parseModuleOverrides(raw: unknown, allow: Array<keyof AgentModules> = ["director", "research", "swarm", "build3d", "visualGuarantee", "repair", "tools", "design"]): AgentModules | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const out: AgentModules = {};
  const obj = (k: string): Record<string, unknown> | undefined => (r[k] && typeof r[k] === "object" && !Array.isArray(r[k]) ? (r[k] as Record<string, unknown>) : undefined);
  const bool = (o: Record<string, unknown> | undefined, k: string): boolean | undefined => (typeof o?.[k] === "boolean" ? (o[k] as boolean) : undefined);
  const can = (k: keyof AgentModules) => allow.includes(k);
  const define = <T extends object>(o: T): T | undefined => {
    const kept = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
    return Object.keys(kept).length ? kept : undefined;
  };
  if (can("director")) { const v = define({ model: bool(obj("director"), "model") }); if (v) out.director = v; }
  if (can("research")) { const v = define({ enabled: bool(obj("research"), "enabled") }); if (v) out.research = v; }
  if (can("swarm")) { const v = define({ enabled: bool(obj("swarm"), "enabled") }); if (v) out.swarm = v; }
  if (can("build3d")) { const o = obj("build3d"); const v = define({ enabled: bool(o, "enabled"), parallel: bool(o, "parallel"), referenceImages: bool(o, "referenceImages") }); if (v) out.build3d = v; }
  if (can("visualGuarantee")) { const v = define({ enabled: bool(obj("visualGuarantee"), "enabled") }); if (v) out.visualGuarantee = v; }
  if (can("tools")) { const v = define({ enabled: bool(obj("tools"), "enabled") }); if (v) out.tools = v; }
  if (can("design")) { const v = define({ enabled: bool(obj("design"), "enabled") }); if (v) out.design = v; }
  if (can("repair")) {
    if (typeof r.repair === "boolean") out.repair = r.repair;
    else {
      const o = obj("repair");
      const num = (k: string) => (typeof o?.[k] === "number" && Number.isFinite(o[k] as number) ? (o[k] as number) : undefined);
      const v = define({ rules: bool(o, "rules"), deterministic: bool(o, "deterministic"), model: bool(o, "model"), remove: bool(o, "remove"), geometry: num("geometry"), maxModelRepairs: num("maxModelRepairs") });
      if (v) out.repair = v;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Apply modules to the options of `createArtifactStreamResponse`. A module that is OFF removes its capability from the options; one that is
 * ON leaves the host's configuration alone (except `repair` and `visualGuarantee`, which have package defaults and are set explicitly).
 */
export function applyModules<T extends Partial<CreateArtifactStreamResponseOptions>>(options: T, m: ResolvedModules): T {
  const out: Partial<CreateArtifactStreamResponseOptions> = { ...options };
  if (!m.director.model) { out.planner = undefined; out.smartIntent = false; }
  if (!m.research.enabled) { out.search = undefined; out.research = false; }
  if (!m.swarm.enabled) out.agents = undefined;
  if (!m.build3d.enabled) { out.scene3d = false; out.parallelScene = false; out.referenceImages = false; }
  if (!m.build3d.parallel) out.parallelScene = false;
  if (!m.build3d.referenceImages) out.referenceImages = false;
  if (!m.visualGuarantee.enabled) out.ensureVisual = false;
  // The design director is an enhancer the package provides: ON turns it on unless the host explicitly said false.
  out.designer = m.design.enabled ? (options.designer === false ? false : options.designer ?? true) : false;
  const r = m.repair;
  out.review3d = r.geometry;
  out.retryEdits = r.model && options.retryEdits !== false;
  if (!r.rules) out.review = false;
  else {
    const host = typeof options.review === "object" && options.review ? options.review : {};
    out.review = { ...host, llm: r.model && host.llm !== false, deterministic: r.deterministic, remove: r.remove, maxRepairs: r.maxModelRepairs, timeoutMs: r.timeoutMs };
  }
  return out as T;
}

/** What a settings screen needs to render the switches: id, label, one-line help, and the path in {@link AgentModules}. */
export const MODULE_TOGGLES: ReadonlyArray<{ id: string; label: string; help: string; path: string; cost: "free" | "model calls" }> = [
  { id: "repair", label: "Fix broken visuals", help: "Check every visual, fix what's broken, and remove what can't be saved.", path: "repair", cost: "model calls" },
  { id: "repair.model", label: "Deeper fixes", help: "Rewrite a visual when quick fixes aren't enough. A little slower.", path: "repair.model", cost: "model calls" },
  { id: "repair.geometry", label: "Check 3D models", help: "Measure each 3D model and keep improving it while it gets better.", path: "repair.geometry", cost: "model calls" },
  { id: "design", label: "Plan the design first", help: "Sketch the layout before drawing, for more polished visuals.", path: "design.enabled", cost: "model calls" },
  { id: "build3d", label: "3D models", help: "Build 3D models when they help. Off keeps every answer 2D and faster.", path: "build3d.enabled", cost: "model calls" },
  { id: "research", label: "Look things up", help: "Read trusted sources before explaining how real things work.", path: "research.enabled", cost: "free" },
  { id: "director", label: "Read the question carefully", help: "Take a moment to work out the best kind of visual.", path: "director.model", cost: "model calls" },
  { id: "visualGuarantee", label: "Always include a visual", help: "If an answer comes without one, add it.", path: "visualGuarantee.enabled", cost: "model calls" },
];
