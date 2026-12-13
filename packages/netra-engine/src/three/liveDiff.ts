/**
 * What the live viewer needs to see: the difference between two versions of a scene, as small steps (add / update / remove), each with the
 * part's "stack" (its primitive, modifiers, edits and the operations applied to it), so a build, an edit or a boolean reads as it happens.
 * Pure data in, pure data out.
 */
import { normalizeScene3D, type Scene3DPart } from "./spec.js";
import type { SceneBuildOp } from "../types/stream.js";

type Rec = Record<string, unknown>;

const short = (v: unknown): string => (typeof v === "number" ? String(Math.round(v * 100) / 100) : "");

/** A part's layers, in the order they were applied: primitive, modifiers, mesh edits, then the graph ops that touched it. */
export function stackOf(part: Scene3DPart, ops: Rec[] = []): string[] {
  const out: string[] = [String(part.base?.type ?? part.type)];
  if (part.edit?.length) for (const e of part.edit) out.push([String(e.op), short(e.width ?? e.levels ?? e.distance ?? e.count ?? e.amount)].filter(Boolean).join(" "));
  else for (const m of part.modifiers ?? []) out.push([String(m.mod), short(m.t ?? m.thickness ?? m.r ?? m.k ?? m.amp ?? m.to)].filter(Boolean).join(" "));
  const mine = (v: unknown) => String(v ?? "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
  for (const o of ops) {
    if (mine(o.of) !== part.id && mine(o.of) !== (part.group ?? part.id)) continue;
    const kind = String(o.op);
    const withs = (Array.isArray(o.with) ? o.with : o.with !== undefined ? [o.with] : []).map(String).join(", ");
    if (kind === "subtract" || kind === "smooth-subtract") out.push(`− ${withs}`);
    else if (kind === "union") out.push(`+ ${withs}`);
    else if (kind === "intersect" || kind === "smooth-intersect") out.push(`∩ ${withs}`);
    else if (kind === "smooth-union" || kind === "blend" || kind === "blob") out.push(`blend ${withs}`);
    else if (kind === "radial" || kind === "ring") out.push(`×${o.count ?? "n"} ${kind}`);
    else if (kind === "array" || kind === "grid") out.push(`×${o.count ?? "n"} ${kind}`);
    else if (kind === "mirror") out.push(`mirror ${o.axis ?? "x"}`);
  }
  return out.slice(0, 7);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Steps that turn `sent` (id to the part last announced) into `parts`. Updates `sent`. */
export function diffParts(sent: Map<string, Scene3DPart>, parts: Scene3DPart[], ops: Rec[] = []): SceneBuildOp[] {
  const out: SceneBuildOp[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    seen.add(p.id);
    const prev = sent.get(p.id);
    if (prev && same(prev, p)) continue;
    sent.set(p.id, p);
    out.push({ op: prev ? "update" : "add", part: p as unknown as Rec, stack: stackOf(p, ops) });
  }
  for (const id of [...sent.keys()]) if (!seen.has(id)) { sent.delete(id); out.push({ op: "remove", id }); }
  return out;
}

/**
 * A part that arrives with modifiers or mesh edits is shown layer by layer: the bare primitive first, then each modifier or edit applied in turn.
 * Returns the raw part at each stage (the last equals the part itself).
 */
export function stagesOfPart(raw: Rec): Rec[] {
  const key = Array.isArray(raw.edit) && raw.edit.length ? "edit" : Array.isArray(raw.modifiers) && raw.modifiers.length ? "modifiers" : null;
  if (!key) return [raw];
  const list = (raw[key] as unknown[]).slice(0, 6);
  const stages: Rec[] = [];
  for (let k = 0; k <= list.length; k++) {
    const stage: Rec = { ...raw };
    if (k === 0) delete stage[key]; else stage[key] = list.slice(0, k);
    stages.push(stage);
  }
  return stages;
}

/** Normalise a parts+ops list; null when there is nothing to draw. */
export function normalizeLive(parts: Rec[], ops: Rec[], space?: "world" | "local"): Scene3DPart[] | null {
  const spec = normalizeScene3D({ space, parts, ...(ops.length ? { ops } : {}) });
  return spec?.parts ?? null;
}
