/**
 * How hard the answer model thinks before writing. `auto` (the default) lets each request choose: an easy question starts instantly,
 * maths, algorithms, long multi-part questions and 3D models think longer. A fixed level overrides that. Saved in this browser.
 */
export type ReasoningEffort = 'auto' | 'instant' | 'low' | 'medium' | 'high';
export const REASONING_EFFORTS: ReasoningEffort[] = ['auto', 'instant', 'low', 'medium', 'high'];
/** What people see. `medium` and `high` read as "Hard" and "Max". */
export const REASONING_LABELS: Record<ReasoningEffort, string> = { auto: 'Auto', instant: 'Instant', low: 'Low', medium: 'Hard', high: 'Max' };
const KEY = 'netra.reasoning.v2';
export const REASONING_EVENT = 'netra-reasoning';

export function readReasoning(): ReasoningEffort {
  try {
    const v = typeof window !== 'undefined' ? window.localStorage.getItem(KEY) : null;
    return v && (REASONING_EFFORTS as string[]).includes(v) ? (v as ReasoningEffort) : 'auto';
  } catch {
    return 'auto';
  }
}

export function writeReasoning(v: ReasoningEffort): void {
  try { window.localStorage.setItem(KEY, v); } catch { /* private mode: this tab only */ }
  try { window.dispatchEvent(new CustomEvent(REASONING_EVENT, { detail: v })); } catch { /* no window */ }
}

/** Server side: a fixed level the request asked for, or undefined (auto: each model call uses the level its plan earns). */
export function reasoningFromHeader(raw: string | null): 'instant' | 'low' | 'medium' | 'high' | undefined {
  return raw === 'instant' || raw === 'low' || raw === 'medium' || raw === 'high' ? raw : undefined;
}
