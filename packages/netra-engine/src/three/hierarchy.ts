import { noteRepair } from "./repairs.js";
/**
 * Hierarchical generation: a part can name a `parent`, and its pos / rot are then RELATIVE to that parent (its local frame).
 * A model describes ONE blade assembly in its own small frame, parents it to the hub, and an op repeats the whole subtree.
 * Positions are composed here, deterministically, so a model never does that arithmetic (fewer tokens, no drift), and the
 * hierarchy is kept (`parent`, `level`) so Explode can open the model layer by layer.
 */
import { eulerToQuat, qMul, rotateVec } from "./ops.js";
import type { Scene3DPart } from "./spec.js";

type V3 = [number, number, number];
type Q4 = [number, number, number, number];

import { MAX_PARTS } from "./limits.js";
export const MAX_DEPTH = MAX_PARTS - 1;
const round = (v: number) => Math.round(v * 1e5) / 1e5;

const quatOf = (p: Scene3DPart): Q4 => (p.quat && p.quat.length === 4 ? (p.quat as Q4) : eulerToQuat((p.rot ?? [0, 0, 0]) as V3));
/** A rotation is a UNIT quaternion: stored values are rounded, so a product down a deep chain is renormalised, or its length drifts. */
const unit = (q: Q4): Q4 => { const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]; };

/** The ids of every descendant of `rootIds` (children, grandchildren...), cycle-safe. */
export function descendants(parts: Scene3DPart[], rootIds: Iterable<string>): Scene3DPart[] {
  const kids = new Map<string, Scene3DPart[]>();
  for (const p of parts) if (p.parent) (kids.get(p.parent) ?? kids.set(p.parent, []).get(p.parent)!).push(p);
  const seen = new Set<string>(rootIds);
  const out: Scene3DPart[] = [];
  const queue = [...seen];
  while (queue.length) {
    const id = queue.shift()!;
    for (const c of kids.get(id) ?? []) if (!seen.has(c.id)) { seen.add(c.id); out.push(c); queue.push(c.id); }
  }
  return out;
}

/** Drop parents that do not exist, break cycles, cap the depth. Returns a new list; never throws. */
export function repairHierarchy(parts: Scene3DPart[]): Scene3DPart[] {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const depthOf = (p: Scene3DPart): number => {
    let d = 0, cur: Scene3DPart | undefined = p;
    const seen = new Set<string>();
    while (cur?.parent) {
      if (seen.has(cur.id)) return Infinity; // cycle
      seen.add(cur.id);
      cur = byId.get(cur.parent);
      if (!cur) return d + 1; // missing parent: handled below
      d++;
    }
    return d;
  };
  return parts.map((p) => {
    if (!p.parent) return p;
    const missing = !byId.has(p.parent) || p.parent === p.id;
    if (missing || depthOf(p) > MAX_DEPTH) {
      noteRepair({ kind: "lost", id: p.id, message: missing ? `"${p.id}": its parent "${p.parent}" does not exist, so it is not attached to anything` : `"${p.id}": its parent chain is a loop or deeper than ${MAX_DEPTH}, so it was detached` });
      const { parent: _x, ...rest } = p;
      return rest as Scene3DPart;
    }
    return p;
  });
}

/**
 * Compose local transforms into world transforms (parents first). A parent's size and shape scale do not scale its children
 * (use `size`); its position and orientation do. Sets `level` (0 for roots).
 */
export function resolveHierarchy(parts: Scene3DPart[]): Scene3DPart[] {
  if (!parts.some((p) => p.parent)) return parts;
  const fixed = repairHierarchy(parts);
  const byId = new Map(fixed.map((p) => [p.id, p]));
  const world = new Map<string, { pos: V3; quat: Q4; level: number }>();
  const visit = (p: Scene3DPart, guard: number): { pos: V3; quat: Q4; level: number } => {
    const hit = world.get(p.id);
    if (hit) return hit;
    const lp = (p.pos ?? [0, 0, 0]) as V3, lq = quatOf(p);
    let out: { pos: V3; quat: Q4; level: number };
    const parent = p.parent && guard < MAX_DEPTH ? byId.get(p.parent) : undefined;
    if (parent) {
      const pw = visit(parent, guard + 1), off = rotateVec(pw.quat, lp);
      out = { pos: [pw.pos[0] + off[0], pw.pos[1] + off[1], pw.pos[2] + off[2]], quat: unit(qMul(pw.quat, lq)), level: pw.level + 1 };
    } else out = { pos: lp, quat: lq, level: 0 };
    world.set(p.id, out);
    return out;
  };
  return fixed.map((p) => {
    const w = visit(p, 0);
    const next: Scene3DPart = { ...p, level: w.level };
    if (p.parent) {
      next.pos = [round(w.pos[0]), round(w.pos[1]), round(w.pos[2])];
      next.quat = [round(w.quat[0]), round(w.quat[1]), round(w.quat[2]), round(w.quat[3])];
      delete next.rot;
      if (p.anim?.pivot) {
        const pw = visit(byId.get(p.parent)!, 0), off = rotateVec(pw.quat, p.anim.pivot as V3);
        next.anim = { ...p.anim, pivot: [round(pw.pos[0] + off[0]), round(pw.pos[1] + off[1]), round(pw.pos[2] + off[2])] };
      }
    }
    return next;
  });
}
