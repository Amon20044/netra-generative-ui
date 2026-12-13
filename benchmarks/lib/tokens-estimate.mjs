// Offline token estimate. The repo's own rule of thumb (docs/BENCHMARKS.md section 2): about 3.6 characters per token
// for English and JSON. This is an ESTIMATE, not a tokenizer. Use provider usage (latency/) for exact counts.
import { figure } from "./figure.mjs";

export const CHARS_PER_TOKEN = 3.6;

export function estimateTokens(text) {
  if (typeof text !== "string") return null;
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/** A figure object (see figure.mjs) for the token estimate of a string. */
export function estimateFigure(text, reason = "chars / 3.6") {
  if (typeof text !== "string") return figure(null, null, "no text");
  return figure(estimateTokens(text), "estimate", reason);
}
