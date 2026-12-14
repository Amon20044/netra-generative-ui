/**
 * Nothing about a scene changes silently. While a scene is normalised inside `withRepairs`, every place that changes or drops what the
 * author wrote records it here:
 * - "lost": something written was ignored or replaced (unknown part type, an op on a missing part, truncation, an anchor that resolves
 *   to nothing). The result differs from the intent, so the model is told and gets one repair round.
 * - "fixed": an automatic correction that keeps the intent (a thin shell built as an open tube, blades turned to radiate, a pattern given
 *   one shared pivot). Reported for visibility and counted; never a reason for another round.
 * Normalisation is synchronous, so a single module-level sink is safe; nested collection restores the outer sink.
 */
export interface SceneRepair {
  kind: "fixed" | "lost";
  /** The part (or op) it concerns, when there is one. */
  id?: string;
  message: string;
}

let sink: SceneRepair[] | null = null;
const MAX = 40;

export function noteRepair(r: SceneRepair): void {
  if (!sink) return;
  if (sink.length >= MAX) {
    // A full warning buffer must never hide the first fatal error.
    if (r.kind === "lost" && !sink.some(x => x.kind === "lost")) sink[MAX - 1] = r;
    return;
  }
  if (sink.some((x) => x.message === r.message)) return;
  sink.push(r);
}

export function withRepairs<T>(fn: () => T): { value: T; repairs: SceneRepair[] } {
  const outer = sink;
  const mine: SceneRepair[] = [];
  sink = mine;
  try {
    return { value: fn(), repairs: mine };
  } finally {
    sink = outer;
  }
}
