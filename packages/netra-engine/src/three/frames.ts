/**
 * Authoring frames: what did the author mean by a child's numbers?
 *
 * A part with a `parent` may be written two ways:
 *   world  ("parent, keep transform" in Blender): `pos` is where the child IS.            x_w = p
 *   local  (an offset in the parent's frame):     `pos` is measured from the parent.      x_w = P_w + R(q_P) p
 *
 * Models write both, often without saying which, and sometimes mix them in one scene. The wrong reading moves a child by its parent's
 * whole offset (a forearm under the floor, a cab metres off its crane). So the frame is MEASURED per child, top-down (parents first, so
 * every parent's world frame is settled before its children are read):
 *
 *   gap(A, B) = max(0, max_k max(B.lo_k - A.hi_k, A.lo_k - B.hi_k))      separation of two world boxes (0 when they touch or overlap)
 *   misfit(A, B) = gap when apart; 0 when nested; else how far the child crosses the parent's surface beyond a shallow seat (see misfit)
 *   g_w = misfit(box(child read as world), box(parent))   g_l = misfit(box(child read as local), box(parent))
 *
 * A reading is DECISIVE when it touches (g <= t_touch) and the other clearly does not (g' > max(t_far, 3 g)). The scene's prior is the
 * declared `space`, else the reading with more decisive children (then: less total gap; a true tie keeps parent offsets, the documented
 * convention, which reads a child that touches either way onto its parent's face rather than its edge). A child leaves the
 * prior only when the other reading is decisive for it. Real assemblies touch their parents; this picks, per child, the reading in which
 * they do, and never moves a child whose two readings are equally plausible away from the scene's own convention.
 *
 * Output: every part in its parent's LOCAL frame (the convention `resolveHierarchy` composes), with world-read children converted by the
 * inverse of their parent's settled world transform:   p_local = R(q_P)^-1 (x_w - P_w),   q_local = q_P^-1 q_w,   pivot likewise.
 */
import { boxOf, orientedQuat } from "./anchors.js";
import { eulerToQuat, qMul, rotateVec } from "./ops.js";
import type { Scene3DPart } from "./spec.js";

type V3 = [number, number, number];
type Q4 = [number, number, number, number];
interface Frame { pos: V3; quat: Q4 }
interface Box { lo: V3; hi: V3 }

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const conj = (q: Q4): Q4 => [-q[0], -q[1], -q[2], q[3]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vec = (v: unknown): V3 => (Array.isArray(v) ? [Number(v[0]) || 0, Number(v[1]) || 0, Number(v[2]) || 0] : [0, 0, 0]);
const rawQuat = (p: Scene3DPart): Q4 => (p.quat && p.quat.length === 4 ? (p.quat as Q4) : eulerToQuat((p.rot ?? [0, 0, 0]) as V3));
/** "axis" (and a span) is always a WORLD direction: it orients the part whatever its parent's turn. */
const hasWorldAxis = (p: Scene3DPart) => p.axis !== undefined && p.axis !== "self" && !p.span;

/** World axis-aligned box of a part placed with frame f: its own (possibly off-centre) box, rotated, scaled, translated. */
export function worldBox(p: Scene3DPart, f: Frame): Box {
  const { c, h } = boxOf(p);
  const sc = Array.isArray(p.scale) ? (p.scale as number[]) : [1, 1, 1];
  const s = [Math.abs(sc[0] ?? 1), Math.abs(sc[1] ?? 1), Math.abs(sc[2] ?? 1)];
  const centre = add(f.pos, rotateVec(f.quat, [c[0] * s[0]!, c[1] * s[1]!, c[2] * s[2]!]));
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

export interface FrameReport {
  parts: Scene3DPart[];
  /** The convention most children follow (declared, or measured). */
  prior: "world" | "local";
  /** Children read against the prior because only the other reading puts them on their parent. */
  flipped: string[];
  /** How many children were converted from world numbers to parent-local ones. */
  converted: number;
  /** Decisive children each way (the evidence behind a measured prior). */
  votes?: { world: number; local: number };
}

/**
 * Settle every child's authoring frame and return the parts in parent-local form. `declared` is the scene's "space" when it says one.
 * Children placed by anchors ("@id.top", "at", "span") are already relative to their parent and are left alone, as are children of a
 * parent whose own place is only known after anchors resolve.
 */
export function resolveAuthoredFrames(parts: Scene3DPart[], declared?: "world" | "local"): FrameReport {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const kids = parts.filter((p) => p.parent && byId.has(p.parent) && p.parent !== p.id);
  if (!kids.length) return { parts, prior: declared ?? "local", flipped: [], converted: 0 };

  // parents first (cycle-safe): depth along the parent chain
  const depth = new Map<string, number>();
  const depthOf = (p: Scene3DPart): number => {
    const hit = depth.get(p.id); if (hit !== undefined) return hit;
    let d = 0, cur: Scene3DPart | undefined = p; const seen = new Set<string>();
    while (cur?.parent && byId.has(cur.parent) && !seen.has(cur.id) && d < 64) { seen.add(cur.id); cur = byId.get(cur.parent); d++; }
    depth.set(p.id, d); return d;
  };
  const order = [...parts].sort((a, b) => depthOf(a) - depthOf(b));

  // the scene's scale: the largest part extent (a gap is judged against the model, not against one bolt)
  let size = 0.1;
  for (const p of parts) { const { h } = boxOf(p); size = Math.max(size, 2 * Math.max(h[0], h[1], h[2])); }
  const tTouch = 0.015 * size, tFar = 0.04 * size;

  const placeable = (c: Scene3DPart) => Array.isArray(c.pos) && !c.at && !c.span;
  type Reading = { frame: Frame; gap: number };
  const read = (c: Scene3DPart, pf: Frame, pBox: Box): { w: Reading; l: Reading } => {
    const own = orientedQuat(c), p = vec(c.pos);
    const wf: Frame = { pos: p, quat: own };
    const lf: Frame = { pos: add(pf.pos, rotateVec(pf.quat, p)), quat: hasWorldAxis(c) ? own : qMul(pf.quat, own) };
    return { w: { frame: wf, gap: misfit(worldBox(c, wf), pBox) }, l: { frame: lf, gap: misfit(worldBox(c, lf), pBox) } };
  };
  const decisive = (mine: number, other: number) => mine <= tTouch && other > Math.max(tFar, 3 * mine);

  // One top-down pass under a policy: returns each part's world frame (or null: only known once anchors resolve) and each child's reading.
  const settle = (choose: (r: { w: Reading; l: Reading }) => "world" | "local") => {
    const frames = new Map<string, Frame | null>();
    const chosen = new Map<string, "world" | "local">();
    let decW = 0, decL = 0, sumW = 0, sumL = 0;
    for (const c of order) {
      const P = c.parent ? byId.get(c.parent) : undefined;
      if (!P || P.id === c.id) { frames.set(c.id, typeof c.pos === "string" ? null : { pos: vec(c.pos), quat: orientedQuat(c) }); continue; }
      const pf = frames.get(P.id) ?? null;
      if (!pf || !placeable(c)) {
        // anchored (or under an anchored parent): its place is relative to the parent once anchors resolve
        frames.set(c.id, pf && c.pos === undefined && !c.at && !c.span ? { pos: pf.pos, quat: hasWorldAxis(c) ? orientedQuat(c) : qMul(pf.quat, orientedQuat(c)) } : null);
        continue;
      }
      const r = read(c, pf, worldBox(P, pf));
      if (decisive(r.w.gap, r.l.gap)) decW++;
      else if (decisive(r.l.gap, r.w.gap)) decL++;
      sumW += r.w.gap; sumL += r.l.gap;
      const pick = choose(r);
      chosen.set(c.id, pick);
      frames.set(c.id, pick === "world" ? r.w.frame : r.l.frame);
    }
    return { frames, chosen, decW, decL, sumW, sumL };
  };

  // 1. measure: each child in the reading that suits it best (ties: world), counting the decisive ones
  const probe = settle((r) => (r.l.gap + 1e-9 < r.w.gap ? "local" : "world"));
  // no decisive evidence either way: the reading with less total gap; a true tie keeps the documented convention (offsets from the parent)
  const measured: "world" | "local" = probe.decW !== probe.decL ? (probe.decW > probe.decL ? "world" : "local") : probe.sumW + tTouch < probe.sumL ? "world" : "local";
  const prior: "world" | "local" = declared ?? measured;
  // 2. settle: the prior, unless the other reading is decisive for that child
  const flippedIds: string[] = [];
  const final = settle((r) => {
    if (prior === "world") return decisive(r.l.gap, r.w.gap) ? "local" : "world";
    return decisive(r.w.gap, r.l.gap) ? "world" : "local";
  });
  for (const [id, pick] of final.chosen) if (pick !== prior) flippedIds.push(id);

  // 3. express world-read children in their parent's settled frame
  let converted = 0;
  const out = parts.map((c) => {
    if (final.chosen.get(c.id) !== "world") return c;
    const pf = final.frames.get(c.parent!);
    if (!pf) return c;
    converted++;
    const inv = conj(pf.quat);
    const toLocal = (v: V3) => rotateVec(inv, sub(v, pf.pos)).map(r6) as V3;
    const next: Scene3DPart = { ...c, pos: toLocal(vec(c.pos)) };
    const parentTurned = Math.abs(pf.quat[3]) < 1 - 1e-9;
    if (c.quat || c.rot || parentTurned) {
      const q = qMul(inv, rawQuat(c));
      next.quat = [r6(q[0]), r6(q[1]), r6(q[2]), r6(q[3])];
      delete next.rot;
    }
    if (c.anim?.pivot && Array.isArray(c.anim.pivot)) next.anim = { ...c.anim, pivot: toLocal(vec(c.anim.pivot)) };
    return next;
  });
  return { parts: out, prior, flipped: flippedIds, converted, votes: { world: probe.decW, local: probe.decL } };
}
