"use client";

import * as React from "react";
import type { StageInfo } from "../types/client.js";
import { narrate } from "./narrate.js";
import { ThinkingDisclosure, useNow, type ThinkingStep } from "./ThinkingDisclosure.js";

export interface AgentTrailViewProps {
  stages: StageInfo[] | undefined;
  /** Start with the steps open. */
  expanded?: boolean;
  /** The answer is still streaming: show "Thinking" with a timer, even before the first step arrives. */
  working?: boolean;
  /** @deprecated The collapsed view no longer lists recent steps; kept so existing callers still compile. */
  liveLines?: number;
  className?: string;
}

/**
 * The agents at work, shown the way ChatGPT and Claude show thinking: one line, "Thinking" with a timer while they work and
 * "Thought for 48s" when they are done. Click it to read what happened, step by step, in plain first-person sentences
 * ("Let me research this for you…", "I read 5 sources, mainly …") with the pages that were read. No agent names, pipelines or timings.
 * Uses `currentColor` and the host's `--nx-*` tokens.
 */
export function AgentTrailView({ stages, expanded = false, working = false, className }: AgentTrailViewProps): React.ReactElement | null {
  const list = (stages ?? []).filter((s) => s.label);
  const current = [...list].reverse().find((s) => s.status === "start");
  // Only a live stream is "working". A saved answer whose last step never finished was cut off: it says so plainly, never a timer
  // that counts up forever.
  const cutOff = !working && Boolean(current);
  const now = useNow(working);
  const [mountedAt] = React.useState(() => Date.now());
  if (!list.length && !working) return null;
  const firstAt = Math.min(...list.map((s) => s.at ?? Number.POSITIVE_INFINITY), working ? mountedAt : Number.POSITIVE_INFINITY);
  const summed = list.reduce((n, s) => n + (s.ms ?? 0), 0);
  // Wall-clock time when the client saw it start; otherwise (a saved chat) the steps' own durations.
  const lastEnd = list.length ? Math.max(...list.map((s) => (s.at ?? firstAt) + (s.ms ?? 0))) : firstAt;
  const elapsed = Number.isFinite(firstAt) ? Math.max(working ? 0 : summed, (working ? now : lastEnd) - firstAt) : summed;
  const state = working ? "working" : cutOff ? "cut" : list.some((s) => s.status === "error") && !list.some((s) => s.status === "done") ? "failed" : "done";
  // One line per step: a step that started and then finished shows how it ended, in the place it started.
  const latest = new Map<string, StageInfo>();
  for (const st of list) latest.set(st.id, st);
  const seen = new Set<string>();
  const unique = list.filter((st) => (seen.has(st.id) ? false : (seen.add(st.id), true))).map((st) => latest.get(st.id)!);
  const steps: ThinkingStep[] = unique.map((s, i) => ({
    key: `${s.id}:${i}`,
    text: narrate(s),
    status: s.status === "error" ? "error" : s.status === "start" ? (working ? "running" : "error") : "done",
    sources: s.sources,
  }));
  return <ThinkingDisclosure state={state} elapsedMs={elapsed} steps={steps} expanded={expanded} rootAttr="data-nx-agent" className={className} />;
}
