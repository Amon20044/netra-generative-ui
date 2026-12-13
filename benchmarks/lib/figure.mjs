// Every reported number carries its provenance. A figure is never a bare number.
//   source "provider"  reported by the model provider in a usage object (exact, as the provider counts it)
//   source "estimate"  computed here from text length (chars / 3.6, not a tokenizer)
//   source "measured"  wall-clock time or byte counts taken on this machine
//   source null        not available; `reason` says why
export const SOURCES = ["provider", "estimate", "measured"];

export function figure(value, source, reason = "") {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return { value: null, source: null, reason: reason || "not available" };
  }
  if (!SOURCES.includes(source)) throw new Error(`figure: unknown source "${source}"`);
  return { value, source, reason: reason || "" };
}

/** Human form used in the markdown table, e.g. "1,234 tokens (estimate)" or "n/a (provider sent no usage)". */
export function fmt(f, unit = "") {
  if (!f || f.value === null) return `n/a${f?.reason ? ` (${f.reason})` : ""}`;
  const v = Number.isInteger(f.value) ? f.value.toLocaleString("en-US") : f.value.toFixed(1);
  return `${v}${unit ? " " + unit : ""} (${f.source})`;
}
