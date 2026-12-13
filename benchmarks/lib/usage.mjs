// Normalise the usage object of OpenAI-compatible responses (OpenCode Go, OpenAI, DeepSeek, OpenRouter, custom gateways)
// and the Anthropic-style shape into one record. Every field is a number or null. A missing field is null with a reason,
// never 0, unless the provider itself reported 0.
//
// Semantics (documented so the numbers can be read correctly):
//   prompt      input tokens billed for the request (prompt_tokens / input_tokens)
//   completion  output tokens (completion_tokens / output_tokens). Includes reasoning tokens when the provider counts them so.
//   reasoning   the part of `completion` spent on hidden reasoning (completion_tokens_details.reasoning_tokens)
//   cached      prompt tokens served from cache (prompt_tokens_details.cached_tokens / cache_read_input_tokens)
//   cacheWrite  prompt tokens written to cache (Anthropic cache_creation_input_tokens), null on OpenAI-style shapes
//   total       prompt + completion (provider total_tokens when sent)
//   costUsd     list price in USD when the provider sends one (OpenCode: usage.opencode.list_cost, else usage.cost)
//   allowanceUsd OpenCode Go plan allowance used (usage.opencode.allowance), null otherwise
import { figure } from "./figure.mjs";

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function normalizeUsage(raw) {
  const empty = (reason) => ({
    source: null, reason, prompt: null, completion: null, reasoning: null, cached: null,
    cacheWrite: null, total: null, costUsd: null, allowanceUsd: null, missing: {},
  });
  if (!raw || typeof raw !== "object") return empty("provider sent no usage object");

  const out = empty(null);
  const outDetails = raw.completion_tokens_details ?? raw.output_tokens_details ?? null;
  const inDetails = raw.prompt_tokens_details ?? raw.input_tokens_details ?? null;

  out.prompt = num(raw.prompt_tokens) ?? num(raw.input_tokens);
  out.completion = num(raw.completion_tokens) ?? num(raw.output_tokens);
  out.reasoning = num(outDetails?.reasoning_tokens) ?? num(raw.reasoning_tokens);
  out.cached = num(inDetails?.cached_tokens) ?? num(raw.cache_read_input_tokens) ?? num(raw.prompt_cache_hit_tokens);
  out.cacheWrite = num(raw.cache_creation_input_tokens);
  out.total = num(raw.total_tokens) ?? (out.prompt !== null && out.completion !== null ? out.prompt + out.completion : null);
  out.costUsd = num(raw.opencode?.list_cost) ?? num(raw.cost);
  out.allowanceUsd = num(raw.opencode?.allowance);

  if (out.prompt === null && out.completion === null) out.reason = "provider usage object has no token counts";
  for (const k of ["prompt", "completion", "reasoning", "cached", "total", "costUsd"]) {
    if (out[k] === null) out.missing[k] = k === "reasoning" ? "provider did not split reasoning tokens" : `provider did not report ${k}`;
  }
  out.source = out.prompt !== null || out.completion !== null ? "provider" : null;
  return out;
}

/** Streams: the usage object arrives in the last chunk (stream_options.include_usage). Take the last one that has any counts. */
export function usageFromChunks(chunks) {
  let found = null;
  for (const c of chunks) if (c && c.usage) found = c.usage;
  return normalizeUsage(found);
}

/** Sum normalised usages. A total is null unless every addend has it, so partial data is never presented as complete. */
export function sumUsage(list) {
  const keys = ["prompt", "completion", "reasoning", "cached", "total", "costUsd"];
  const out = { calls: list.length, sources: { provider: 0, none: 0 } };
  for (const k of keys) {
    const vals = list.map((u) => u[k]);
    out[k] = vals.every((v) => v !== null) && vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  }
  for (const u of list) (u.source === "provider" ? (out.sources.provider++) : (out.sources.none++));
  return out;
}

export const asFigure = (value, reason) => figure(value, value === null ? null : "provider", reason);
