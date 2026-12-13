/**
 * Quiz spec: what a model writes, repaired into something the live runtime can
 * grade deterministically. Untrusted input is clamped (<= 12 questions, <= 6
 * options, bounded strings); a question that cannot be made answerable is dropped.
 *
 *   { "title": "Mitochondria", "passMark": 60, "questions": [
 *     { "type": "mcq", "q": "...", "options": ["..",".."], "answer": 1, "explain": ".." },
 *     { "type": "multi", "q": "...", "options": [..], "answer": [0,2] },
 *     { "type": "truefalse", "q": "...", "answer": true },
 *     { "type": "short", "q": "...", "accept": ["ATP"] }  |  { "numeric": 3.14, "tolerance": 0.01 },
 *     { "type": "open", "q": "...", "keyPoints": ["energy","oxygen"] } | "concepts": [{"name","any":[..],"weight"}],
 *       "sample": "a strong answer", "minWords": 8 } ] }
 */
export type QuizQuestionType = "mcq" | "multi" | "truefalse" | "short" | "open";

export interface QuizConcept {
  name: string;
  any: string[];
  weight?: number;
}

export interface QuizQuestion {
  type: QuizQuestionType;
  q: string;
  options?: string[];
  /** mcq: option index; multi: indices; truefalse: boolean. */
  answer?: number | number[] | boolean;
  accept?: string[];
  numeric?: number;
  tolerance?: number;
  concepts?: QuizConcept[];
  minWords?: number;
  sample?: string;
  explain?: string;
  points?: number;
}

export interface QuizSpec {
  title?: string;
  passMark?: number;
  questions: QuizQuestion[];
}

const MAX_QUESTIONS = 12;
const text = (v: unknown, max: number): string => String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const num = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const strings = (v: unknown, max: number, each: number): string[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]).map((x) => text(x, each)).filter(Boolean).slice(0, max);

/** An answer may be an index, a letter ("B"), or the option's own text. */
function optionIndex(a: unknown, options: string[]): number {
  if (typeof a === "number" && Number.isInteger(a)) return a >= 0 && a < options.length ? a : a >= 1 && a <= options.length ? a - 1 : -1;
  const s = text(a, 200);
  if (/^[A-Fa-f]$/.test(s)) { const i = s.toUpperCase().charCodeAt(0) - 65; return i < options.length ? i : -1; }
  if (/^\d$/.test(s)) { const i = Number(s); return i < options.length ? i : -1; }
  const i = options.findIndex((o) => o.toLowerCase() === s.toLowerCase());
  return i;
}

function conceptsOf(o: Record<string, unknown>): QuizConcept[] {
  const out: QuizConcept[] = [];
  if (Array.isArray(o.concepts)) {
    for (const c of o.concepts.slice(0, 8)) {
      const r = (c && typeof c === "object" ? c : { name: c }) as Record<string, unknown>;
      const name = text(r.name ?? (Array.isArray(r.any) ? r.any[0] : ""), 60);
      const any = strings(r.any ?? r.name, 8, 60);
      if (name && any.length) out.push({ name, any, ...(r.weight !== undefined ? { weight: num(r.weight, 0.1, 5, 1) } : {}) });
    }
  }
  if (!out.length) {
    for (const k of strings(o.keyPoints ?? o.key_points ?? o.keywords, 8, 60)) out.push({ name: k, any: [k] });
  }
  return out;
}

function normalizeQuestion(raw: unknown): QuizQuestion | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const q = text(o.q ?? o.question ?? o.prompt, 400);
  if (!q) return null;
  const common = { q, ...(o.explain || o.explanation ? { explain: text(o.explain ?? o.explanation, 400) } : {}), ...(o.points !== undefined ? { points: num(o.points, 0.5, 10, 1) } : {}) };
  const kind = String(o.type ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const options = strings(o.options ?? o.choices, 6, 140);

  if (typeof o.answer === "boolean" || kind === "truefalse" || kind === "tf" || kind === "boolean") {
    const a = typeof o.answer === "boolean" ? o.answer : String(o.answer).toLowerCase() === "true";
    return { type: "truefalse", ...common, answer: a };
  }
  if (options.length >= 2) {
    if (kind === "multi" || kind === "multiple" || kind === "checkbox" || Array.isArray(o.answer)) {
      const idx = [...new Set((Array.isArray(o.answer) ? o.answer : [o.answer]).map((a) => optionIndex(a, options)).filter((i) => i >= 0))].sort((a, b) => a - b);
      return idx.length ? { type: "multi", ...common, options, answer: idx } : null;
    }
    const i = optionIndex(o.answer, options);
    return i >= 0 ? { type: "mcq", ...common, options, answer: i } : null;
  }
  if (o.numeric !== undefined || (kind === "numeric" && o.answer !== undefined)) {
    const v = Number(o.numeric ?? o.answer);
    return Number.isFinite(v) ? { type: "short", ...common, numeric: v, tolerance: num(o.tolerance, 0, 1e9, 0) } : null;
  }
  const concepts = conceptsOf(o);
  if (kind === "open" || kind === "essay" || kind === "subjective" || kind === "longanswer" || concepts.length) {
    return { type: "open", ...common, concepts, ...(o.sample || o.modelAnswer ? { sample: text(o.sample ?? o.modelAnswer, 600) } : {}), ...(o.minWords !== undefined ? { minWords: Math.round(num(o.minWords, 0, 200, 6)) } : {}) };
  }
  const accept = strings(o.accept ?? o.answers ?? o.answer, 8, 80);
  return accept.length ? { type: "short", ...common, accept } : null;
}

/** Repair an untrusted quiz. Returns null when no question survives. Never throws. */
export function normalizeQuiz(input: unknown): QuizSpec | null {
  try {
    const raw = (typeof input === "string" ? JSON.parse(input) : input) as Record<string, unknown> | unknown[] | null;
    if (!raw) return null;
    const list = Array.isArray(raw) ? raw : (raw as Record<string, unknown>).questions;
    if (!Array.isArray(list)) return null;
    const questions = list.slice(0, MAX_QUESTIONS).map(normalizeQuestion).filter((x): x is QuizQuestion => x !== null);
    if (!questions.length) return null;
    const meta = (Array.isArray(raw) ? {} : raw) as Record<string, unknown>;
    return { ...(meta.title ? { title: text(meta.title, 80) } : {}), ...(meta.passMark !== undefined ? { passMark: Math.round(num(meta.passMark, 0, 100, 60)) } : {}), questions };
  } catch {
    return null;
  }
}
