import { event } from "../stream/events.js";
import type { Emit } from "../core/lifecycle.js";
import { runWithDeadline } from "../utils/deadline.js";
import type { PipelineContext, PipelineStage, Prefetched, SourceRef, StageResult } from "./types.js";

export const DEFAULT_STAGE_TIMEOUT_MS = 8000;

/** Reject after `ms`, so a slow tool never stalls the answer. */
export function withTimeout<T>(promise: Promise<T> | T, ms: number, label: string, signal?: AbortSignal): Promise<T> {
  // An already-started promise must still have a rejection handler on pre-abort.
  const work = Promise.resolve(promise);
  void work.catch(() => {});
  return runWithDeadline(() => work, ms, label, signal);
}

export interface PipelineOutcome {
  /** Concatenated host-instruction contexts, for the system prompt. */
  context: string;
  /** Concatenated evidence contexts (retrieved or derived from retrieval): fenced in the user turn, never the system prompt. */
  evidence: string;
  sources: SourceRef[];
  results: Record<string, StageResult | undefined>;
}

const dedupeSources = (list: SourceRef[]): SourceRef[] => {
  const seen = new Set<string>();
  return list.filter((s) => (seen.has(s.url) ? false : (seen.add(s.url), true))).slice(0, 12);
};

/**
 * Run stages in order, emitting `stage` events so the UI can show progress
 * ("Researching...", "4 sources"). A `concurrent` stage runs beside the ones after it (its result is still merged in stage order).
 * Never throws: a failed stage is reported and skipped. Prefetched work the final plan did not use is aborted at the end.
 */
export async function runPipeline(stages: PipelineStage[], ctx: Omit<PipelineContext, "shared">, emit: Emit): Promise<PipelineOutcome> {
  const shared: Record<string, StageResult | undefined> = Object.create(null);
  const ordered: Array<StageResult | undefined> = [];
  const pending: Promise<void>[] = [];
  const used = new Set<string>();

  const exec = async (stage: PipelineStage, index: number, full: PipelineContext): Promise<void> => {
    emit(event.stage(stage.id, stage.label, "start"));
    try {
      const early = ctx.prefetched?.get(stage.id);
      let reuse = false;
      try { reuse = Boolean(early && stage.prefetchKey && stage.prefetchKey(full) === early.key); } catch { reuse = false; }
      if (reuse) used.add(stage.id);
      const result = reuse && early ? ((await early.result) || {}) : (await runWithDeadline(
        (signal) => stage.run({
          ...full, signal,
          reportAgent: (agent, status, detail, ms) => {
            if (!signal.aborted) emit(event.stage(`${stage.id}.${agent.id}`, agent.label, status, detail, undefined, { from: stage.id, ms, needs: agent.dependsOn?.map((id) => `${stage.id}.${id}`) }));
          },
        }),
        stage.timeoutMs ?? DEFAULT_STAGE_TIMEOUT_MS, stage.id, ctx.signal,
      )) || {};
      shared[stage.id] = result;
      ordered[index] = result;
      emit(event.stage(stage.id, stage.label, "done", result.detail, result.sources));
    } catch (error) {
      emit(event.stage(stage.id, stage.label, "error", error instanceof Error ? error.message : String(error)));
    }
  };

  for (const [index, stage] of stages.entries()) {
    const full: PipelineContext = { ...ctx, shared };
    let active = true;
    try { active = stage.when ? stage.when(full) : true; } catch { active = false; }
    if (!active) continue;
    if (ctx.signal?.aborted) break;
    if (stage.concurrent) pending.push(exec(stage, index, full));
    else await exec(stage, index, full);
  }
  await Promise.all(pending);
  if (ctx.prefetched) for (const [id, entry] of ctx.prefetched) if (!used.has(id)) entry.abort?.();

  const contexts: string[] = [];
  const evidence: string[] = [];
  let sources: SourceRef[] = [];
  for (const result of ordered) {
    if (!result) continue;
    if (result.context?.trim()) (result.trust === "evidence" ? evidence : contexts).push(result.context.trim());
    if (result.sources?.length) sources = dedupeSources([...sources, ...result.sources]);
  }
  return { context: contexts.join("\n\n"), evidence: evidence.join("\n\n"), sources, results: shared };
}

/**
 * Start the stages that opted in (PipelineStage.prefetchKey) with a provisional plan, before the final plan is known. Silent: no events.
 * runPipeline reuses a result only when the final plan gives the same key; otherwise the stage runs again normally.
 */
export function prefetchStages(stages: PipelineStage[], ctx: Omit<PipelineContext, "shared">): Prefetched {
  const out: Prefetched = new Map();
  for (const stage of stages) {
    if (!stage.prefetchKey) continue;
    const full: PipelineContext = { ...ctx, shared: Object.create(null) };
    try {
      if (stage.when && !stage.when(full) && !stage.speculative) continue;
      const key = stage.prefetchKey(full);
      const stop = new AbortController();
      const signal = ctx.signal ? AbortSignal.any([ctx.signal, stop.signal]) : stop.signal;
      const result = runWithDeadline((s) => stage.run({ ...full, signal: s }), stage.timeoutMs ?? DEFAULT_STAGE_TIMEOUT_MS, stage.id, signal) as Promise<StageResult | void>;
      result.catch(() => undefined);
      out.set(stage.id, { key, result, abort: () => stop.abort() });
    } catch { /* not prefetched: runs normally */ }
  }
  return out;
}
