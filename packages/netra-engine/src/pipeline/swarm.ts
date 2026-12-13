import { normalizeScene3DReport } from "../three/spec.js";
import type { GenerateText } from "../types/server.js";
import type { Agent, PipelineContext, PipelineStage, SearchFn, SourceRef, StageResult } from "./types.js";
import { DEFAULT_STAGE_TIMEOUT_MS } from "./run.js";
import { runWithDeadline } from "../utils/deadline.js";
import { createResearchStage, type ResearchOptions } from "./research.js";
import { repairJson } from "../utils/repairJson.js";

export interface SwarmOptions {
  agents: Agent[];
  /**
   * The manager picks which agents to call. Default: every agent whose `when` passes
   * (deterministic). Give `generateText` to let a model choose from the descriptions;
   * its answer is validated against your agent ids, and any failure falls back to the rules.
   */
  generateText?: GenerateText;
  /** Stage-level limit (default 12s). Agents have their own `timeoutMs`. */
  timeoutMs?: number;
  /** Runs for the whole swarm only when true (default: when the director enabled research or 3D). */
  when?: (ctx: PipelineContext) => boolean;
}

async function chooseAgents(agents: Agent[], ctx: PipelineContext, gen?: GenerateText): Promise<Agent[]> {
  const eligible = agents.filter((a) => { try { return a.when ? a.when(ctx) : true; } catch { return false; } });
  if (!gen || eligible.length <= 1) return eligible;
  const history = ctx.messages.filter((message) => message.role === "user" && typeof message.content === "string")
    .slice(-5, -1).map((message) => String(message.content).slice(0, 220));
  try {
    const text = await runWithDeadline((signal) => gen({
      system: `You are the manager of a small team of agents. Decide which are needed to prepare context for answering the user. Reply with ONLY a JSON array of agent ids, e.g. ["researcher"]. Only choose from the list. Use the latest request as the task. Use earlier turns only to resolve references and ongoing intent. Select the fewest specialists whose work is required, including none for a small edit or simple explanation.`,
      prompt: `User question: ${ctx.query}\nPrimary intent: ${ctx.plan.intent}\nEarlier user requests: ${JSON.stringify(history)}\nAgents:\n${eligible.map((a) => `- ${a.id}: ${a.description}`).join("\n")}`,
      temperature: 0,
      abortSignal: signal,
    }), 3000, "agent selection", ctx.signal);
    const ids: unknown = repairJson(text, { expect: "array" }).value;
    if (!Array.isArray(ids) || !ids.every((id) => eligible.some((a) => a.id === id))) return eligible;
    const picked = eligible.filter((a) => ids.includes(a.id));
    // An agent's dependencies come along even if the manager forgot them.
    const need = new Set(picked.map((a) => a.id));
    for (let changed = true; changed; ) {
      changed = false;
      for (const a of eligible) if (need.has(a.id)) for (const d of a.dependsOn ?? []) if (!need.has(d) && eligible.some((e) => e.id === d)) { need.add(d); changed = true; }
    }
    return eligible.filter((a) => need.has(a.id));
  } catch {
    return eligible;
  }
}

/**
 * A swarm: a manager chooses specialists, they run in dependency waves (agents in a
 * wave run in parallel), and their outputs are merged into the prompt. Every agent is
 * isolated: one that fails or times out is reported and skipped.
 */
export function createSwarm(options: SwarmOptions): PipelineStage {
  if (new Set(options.agents.map((a) => a.id)).size !== options.agents.length) {
    throw new Error("Each swarm agent must have a unique id");
  }
  return {
    id: "swarm",
    providesSearch: options.agents.some((a) => a.providesSearch),
    label: "Agents",
    timeoutMs: options.timeoutMs ?? 12_000,
    when: options.when ?? ((ctx) => ctx.plan.features.research || ctx.plan.features.scene3d),
    async run(ctx) {
      const chosen = await chooseAgents(options.agents, ctx, options.generateText);
      const results: Record<string, StageResult | undefined> = Object.create(null);
      const pending = new Set(chosen);
      const completed = new Set<string>();
      let ran = 0;
      const contexts: string[] = [];
      let sources: SourceRef[] = [];
      while (pending.size) {
        ctx.signal?.throwIfAborted();
        const wave = [...pending].filter((a) => (a.dependsOn ?? []).every((id) => completed.has(id)));
        if (!wave.length) {
          for (const a of pending) {
            const missing = a.dependsOn?.filter((id) => !completed.has(id));
            const detail = `skipped: unavailable dependencies: ${missing?.join(", ")}`;
            results[a.id] = { detail };
            ctx.reportAgent?.(a, "error", detail);
          }
          break;
        }
        const upstream = { ...results };
        await Promise.all(
          wave.map(async (agent) => {
            pending.delete(agent);
            ran++;
            const start = Date.now();
            ctx.reportAgent?.(agent, "start");
            try {
              const r = (await runWithDeadline((signal) => agent.run({ ...ctx, signal, upstream }), agent.timeoutMs ?? DEFAULT_STAGE_TIMEOUT_MS, agent.id, ctx.signal)) || {};
              results[agent.id] = r;
              completed.add(agent.id);
              ctx.reportAgent?.(agent, "done", r.detail, Date.now() - start);
            } catch (error) {
              const detail = error instanceof Error ? error.message : "error";
              results[agent.id] = { detail: `skipped: ${detail}` };
              ctx.reportAgent?.(agent, "error", detail, Date.now() - start);
            }
          }),
        );
      }
      for (const a of chosen) {
        const r = results[a.id];
        if (r?.context?.trim()) contexts.push(r.context.trim());
        if (r?.sources) sources = [...sources, ...r.sources];
      }
      // Agents work from retrieved material, so what they hand on is evidence too.
      return { trust: "evidence", context: contexts.join("\n\n"), sources, detail: `${ran} agent${ran === 1 ? "" : "s"} ran, ${completed.size} completed`, data: results };
    },
  };
}

// ----------------------------------------------------------------- ready-made agents

/** Searches the web and writes the sourced brief (the same engine as the default research stage). */
export function researcherAgent(options: ResearchOptions): Agent {
  const stage = createResearchStage(options);
  return {
    id: "researcher",
    providesSearch: true,
    label: "Researcher",
    description: "Searches the web to learn how something real works, what its parts are and how they are arranged.",
    when: (ctx) => ctx.plan.features.research,
    timeoutMs: options.timeoutMs ?? 9000,
    run: (ctx) => stage.run(ctx),
  };
}

const MODELER_SYSTEM = `You design 3D scenes as a short JSON "operator stack". Output ONLY one JSON object, nothing else.
Shape: {"parts":[{"id","group","label","type","size","pos","rot","color"|"material","shader","anim"}],"ops":[...]}
Types: pipe [outerRadius,boreRadius,length], spring [coilRadius,wireRadius,length,turns], box [w,h,d], sphere [r], cylinder [rTop,rBot,h], cone [r,h], torus [R,r], capsule [r,len], lathe {points:[[radius,y]]}, extrude {points:[[x,y]],depth}.
Describe ONE of each repeated part, then repeat it with ops: {"op":"radial","of":"blade","count":4,"axis":"y","center":[0,0,0]} | {"op":"array","of":"car","count":3,"offset":[3,0,0]} | {"op":"ring","of":"engine","count":8,"radius":0.3,"axis":"y"} | {"op":"mirror","of":"wheel","axis":"z"}.
y is up; keep the object within 8 units; at most 12 distinct parts; use real counts and arrangements from the research; Use stable parent IDs and realistic materials for machinery.`;

/** Drafts a 3D scene (parts + ops) from the researcher's structure notes. The writer may adopt or refine it. */
export function modelerAgent(options: {
  generateText: GenerateText;
  timeoutMs?: number;
  /** Use a prior research stage when available, while permitting CAD from user-supplied dimensions. */
  requireResearcher?: boolean;
  when?: Agent["when"];
}): Agent {
  return {
    id: "modeler",
    label: "3D modeler",
    description: "Designs a 3D scene (parts and repeat operations) for a physical object or mechanism, using the research.",
    dependsOn: options.requireResearcher === false ? [] : ["researcher"],
    when: (ctx) => ctx.plan.features.scene3d && (options.when?.(ctx) ?? true),
    timeoutMs: options.timeoutMs ?? 10_000,
    async run(ctx) {
      const research = ctx.upstream.researcher?.context ?? ctx.shared.research?.context ?? "";
      const text = await options.generateText({
        system: MODELER_SYSTEM,
        prompt: `Object: ${ctx.query}\n\n${research || "(no research available; use common knowledge)"}`,
        temperature: 0.3,
        abortSignal: ctx.signal,
      });
      const draft = repairJson(text, { expect: "object", maxLength: 20000 });
      if (!draft.ok || draft.truncated || JSON.stringify(draft.value).length > 8000) return { detail: "no bounded draft" };
      try {
        const raw: unknown = draft.value;
        const { spec, repairs } = normalizeScene3DReport(raw);
        if (!spec?.parts?.length || repairs.some((repair) => repair.kind === "lost")) return { detail: "draft failed geometry input checks" };
        return { context: `3D MODELER DRAFT (use as a starting point and validate the finished scene):\n${JSON.stringify(raw)}`, detail: "scene drafted" };
      } catch {
        return { detail: "invalid draft" };
      }
    },
  };
}

/** The standard team: researcher (+ modeler when a text generator is available). */
export function defaultSwarm(options: { search: SearchFn; generateText?: GenerateText }): PipelineStage {
  const agents: Agent[] = [researcherAgent({ search: options.search, generateText: options.generateText })];
  if (options.generateText) agents.push(modelerAgent({ generateText: options.generateText }));
  return createSwarm({ agents, generateText: options.generateText });
}

