/**
 * World boxes of authored parts, and how two boxes sit against each other. Used by inspection (diagnostics only: nothing here moves a part).
 */
import { boxOf } from "./anchors.js";
import { rotateVec } from "./ops.js";
import type { Scene3DPart } from "./spec.js";

type V3 = [number, number, number];
type Q4 = [number, number, number, number];
interface Frame { pos: V3; quat: Q4 }
interface Box { lo: V3; hi: V3 }

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** World axis-aligned box of a part placed with frame f: its own (possibly off-centre) box, rotated, scaled, translated. */
export function worldBox(p: Scene3DPart, f: Frame): Box {
  const { c, h } = boxOf(p);
  const sc = Array.isArray(p.scale) ? (p.scale as number[]) : [p.scale ?? 1, p.scale ?? 1, p.scale ?? 1];
  const s = [Math.abs(sc[0] ?? 1), Math.abs(sc[1] ?? 1), Math.abs(sc[2] ?? 1)];
  const centre = add(f.pos, rotateVec(f.quat, [c[0] * (sc[0] ?? 1), c[1] * (sc[1] ?? 1), c[2] * (sc[2] ?? 1)]));
  const e: V3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const col = rotateVec(f.quat, [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0]);
    for (let j = 0; j < 3; j++) e[j]! += Math.abs(col[j]!) * h[k]! * s[k]!;
  }
  return { lo: sub(centre, e), hi: add(centre, e) };
}

/** Separation between two boxes: 0 when they touch or overlap. */
export function boxGap(a: Box, b: Box): number {
  let g = 0;
  for (let k = 0; k < 3; k++) g = Math.max(g, b.lo[k]! - a.hi[k]!, a.lo[k]! - b.hi[k]!);
  return Math.max(0, g);
}

const within = (a: Box, b: Box, e: number) => [0, 1, 2].every((k) => a.lo[k]! >= b.lo[k]! - e && a.hi[k]! <= b.hi[k]! + e);

/**
 * How badly a child box sits against its parent box (0 = a real joint):
 *   apart                -> the gap between them;
 *   nested               -> 0 (a piston in its cylinder, a hub inside its wheel: one wholly inside the other);
 *   crossing the surface -> the shortest way out, d = min_k min(c.hi_k - p.lo_k, p.hi_k - c.lo_k), beyond a shallow seat of a quarter of the child's own extent on
 *                           that axis: max(0, d - e_k / 4). A peg seated in a socket scores 0; a forearm sunk half into the upper arm does not.
 */
export function misfit(child: Box, parent: Box, eps = 1e-6): number {
  const gap = boxGap(child, parent);
  if (gap > 0) return gap;
  if (within(child, parent, eps) || within(parent, child, eps)) return 0;
  let best = Infinity, ext = 0;
  for (let k = 0; k < 3; k++) {
    // penetration depth along k: the shorter push that clears the parent (the minimal translation of the separating-axis test)
    const o = Math.min(child.hi[k]! - parent.lo[k]!, parent.hi[k]! - child.lo[k]!);
    if (o < best) { best = o; ext = child.hi[k]! - child.lo[k]!; }
  }
  return Math.max(0, best - ext / 4);
}
