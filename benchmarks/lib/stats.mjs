// Summary statistics that ignore missing samples (null) and say how many samples they used.

/** Linear-interpolated percentile of a numeric array (p in 0..100). Returns null for an empty array. */
export function percentile(values, p) {
  const xs = values.filter((v) => typeof v === "number" && Number.isFinite(v)).sort((a, b) => a - b);
  if (!xs.length) return null;
  if (xs.length === 1) return xs[0];
  const rank = (p / 100) * (xs.length - 1);
  const lo = Math.floor(rank), hi = Math.ceil(rank);
  return xs[lo] + (xs[hi] - xs[lo]) * (rank - lo);
}

export function summarize(values) {
  const xs = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  const n = xs.length;
  if (!n) return { n: 0, min: null, p50: null, p90: null, max: null, mean: null };
  return {
    n,
    min: Math.min(...xs),
    p50: percentile(xs, 50),
    p90: percentile(xs, 90),
    max: Math.max(...xs),
    mean: xs.reduce((a, b) => a + b, 0) / n,
  };
}
