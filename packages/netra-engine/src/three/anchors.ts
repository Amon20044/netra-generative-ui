/**
 * Orientation, attachment and measurement: the rules that let a model place things exactly without doing trigonometry.
 *
 * COORDINATES: metres, y up, x to the right, z toward the viewer. Objects rest on y = 0.
 *
 * Every primitive has ONE canonical main axis (its "length" or "axle" direction) in its own frame:
 *   cylinder, cone, capsule, box (height), sphere, lathe, arrow  ->  +y
 *   torus (the axle through the hole), ring, plane (their normal), extrude (the extrusion depth)  ->  +z
 *
 * Instead of Euler angles a part can say:
 *   "axis": "x" | "y" | "z" | [x,y,z]          point the main axis this way (a wheel: torus "axis":"x" = axle along x)
 *   "roll": degrees                            twist about that axis
 *   "span": [A, B]                             a bar from A to B: centre, direction AND length are computed (length goes into size)
 *   "pos": "@frame.end" or {"at":"frame.end","offset":[0,0.1,0]}   place at another part's anchor
 * A, B and pivots accept points [x,y,z] or anchor references "@id.anchor".
 *
 * Anchors of a part, in world space: center, start, end (the two ends along the main axis), top, bottom, left, right, front, back
 * (the centres of the faces of its box, in its own frame: +y, -y, -x, +x, +z, -z), rim (a point on the outer edge, for wheels and discs).
 *
 * Motion about an axis: anim { type: "spin" | "swing", axis: "self" | "x" | "y" | "z" | [x,y,z], pivot: point or "@id.anchor" }.
 * "self" = the part's own main axis (a wheel spins on its axle). Children of a spinning part spin with it (rigid body).
 */
import { sdfAabb } from "./sdf.generated.js";
import type { Scene3DPart } from "./spec.js";
import { eulerToQuat, qMul, rotateVec } from "./ops.js";

export type V3 = [number, number, number];
export type Q4 = [number, number, number, number];
/**
 * Where on a part another part can attach or pivot: "center", "com" (centre of mass), "start" / "end" (the two ends along its main axis),
 * a face ("top", "bottom", "left", "right", "front", "back"), "rim", or an EDGE or CORNER of its box by joining faces: "top-left",
 * "bottom-front-right" (the bottom of a door's hinge edge is "left-bottom").
 */
export type AnchorName = string;
export const ANCHOR_NAMES: readonly AnchorName[] = ["center", "com", "start", "end", "top", "bottom", "left", "right", "front", "back", "rim"];

const round = (v: number) => Math.round(v * 1e5) / 1e5;
const rv = (v: V3): V3 => [round(v[0]), round(v[1]), round(v[2])];
const len = (v: V3) => Math.hypot(v[0], v[1], v[2]);
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const norm = (v: V3): V3 => { const l = len(v); return l < 1e-9 ? [0, 1, 0] : [v[0] / l, v[1] / l, v[2] / l]; };
const qConj = (q: Q4): Q4 => [-q[0], -q[1], -q[2], q[3]];
const qAxisAngle = (axis: V3, rad: number): Q4 => { const a = norm(axis), s = Math.sin(rad / 2); return [a[0] * s, a[1] * s, a[2] * s, Math.cos(rad / 2)]; };
/** The shortest rotation taking unit vector a onto unit vector b. */
export function qFromTo(a: V3, b: V3): Q4 {
  const u = norm(a), v = norm(b), d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  if (d > 1 - 1e-9) return [0, 0, 0, 1];
  if (d < -1 + 1e-9) { // opposite: turn 180 degrees about any perpendicular
    const p = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const ax = norm([u[1] * p[2]! - u[2] * p[1]!, u[2] * p[0]! - u[0] * p[2]!, u[0] * p[1]! - u[1] * p[0]!]);
    return [ax[0], ax[1], ax[2], 0];
  }
  const c: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const q: Q4 = [c[0], c[1], c[2], 1 + d];
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** A part's base shape type (an sdf/mesh part keeps its primitive in `base`). */
const shapeOf = (p: Scene3DPart): string => (p.type === "sdf" || p.type === "mesh" ? (p.base?.type ?? p.type) : p.type);
const sizeOf = (p: Scene3DPart): number[] => (p.type === "sdf" || p.type === "mesh" ? (p.base?.size ?? p.size ?? []) : p.size ?? []);

/** The canonical main axis of a primitive, in its own frame. */
export function mainAxis(type: string): V3 {
  return type === "loft" ? [1, 0, 0] : type === "torus" || type === "ring" || type === "plane" || type === "extrude" || type === "gear" ? [0, 0, 1] : [0, 1, 0];
}

/** Half extents of the part's own box (unscaled, local frame), matching the renderer's size conventions. */
export function halfExtents(p: Scene3DPart): V3 {
  const s = sizeOf(p), t = shapeOf(p);
  const n = (i: number, d: number) => (typeof s[i] === "number" ? (s[i] as number) : d);
  switch (t) {
    case "loft": { if (Array.isArray(p.sections) && p.sections.length > 1) { const b = sectionBox(p.sections); return [Math.max(Math.abs(b.lo[0]), Math.abs(b.hi[0])), Math.max(Math.abs(b.lo[1]), Math.abs(b.hi[1])), b.hi[2]]; } const st = (p.stations ?? []) as number[][]; if (!st.length) return [0.5, 0.5, 0.5]; return [Math.max(...st.map((q) => Math.abs(q[0] ?? 0))), Math.max(...st.map((q) => (q[2] ?? 0) / 2 + Math.abs(q[3] ?? 0))), Math.max(...st.map((q) => (q[1] ?? 0) / 2))]; }
    case "gear": return [n(0, 0.5) * 1.12, n(0, 0.5) * 1.12, n(1, 0.12) / 2];
    case "polymesh": { const vs = (p.vertices ?? []) as number[][]; return vs.length ? ([0, 1, 2].map((k) => Math.max(...vs.map((v) => Math.abs(v[k] ?? 0)))) as V3) : [0.5, 0.5, 0.5]; }
    case "box": return [n(0, 1) / 2, n(1, n(0, 1)) / 2, n(2, n(0, 1)) / 2];
    case "pipe": { const r = n(0, 0.5); return [r, n(2, 1) / 2, r]; }
    case "screw": { const r = n(0, 0.16), head = n(3, r * 1.8); return [head, (n(1, 1.2) + 0.65 * r) / 2, head]; }
    case "spring": { const wire = n(1, 0.03), r = n(0, 0.5) + wire; return [r, n(2, 1) / 2 + wire, r]; }
    case "cylinder": { const r = Math.max(n(0, 0.5), n(1, n(0, 0.5))); return [r, n(2, 1) / 2, r]; }
    case "cone": return [n(0, 0.5), n(1, 1) / 2, n(0, 0.5)];
    case "capsule": return [n(0, 0.3), n(1, 1) / 2 + n(0, 0.3), n(0, 0.3)];
    case "torus": return [n(0, 1) + n(1, 0.2), n(0, 1) + n(1, 0.2), n(1, 0.2)];
    case "ring": return [n(1, 1), n(1, 1), 0.001];
    case "plane": return [n(0, 1) / 2, n(1, 1) / 2, 0.001];
    case "extrude": return [0.5, 0.5, (p.depth ?? 0.5) / 2];
    case "sphere": return [n(0, 1), n(0, 1), n(0, 1)];
    default: return [n(0, 0.5), n(1, n(0, 0.5)), n(0, 0.5)];
  }
}

const LOCAL_DIR: Record<string, V3> = { top: [0, 1, 0], bottom: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, 1], back: [0, 0, -1] };

/** The box of a section loft's measured outlines: x along the stations, y over every outline point, z = +-max half width. */
function sectionBox(sections: Array<[number, number[][]]>): { lo: V3; hi: V3 } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, w = 0;
  for (const [x, pts] of sections) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); for (const q of pts) { w = Math.max(w, Math.abs(q[0] ?? 0)); y0 = Math.min(y0, q[1] ?? 0); y1 = Math.max(y1, q[1] ?? 0); } }
  return { lo: [x0, y0, -w], hi: [x1, y1, w] };
}

/** A part's own box: its centre (a loft's is where its stations are, not its origin) and half sizes. */
export function boxOf(p: Scene3DPart): { c: V3; h: V3 } {
  const pts = Array.isArray(p.points) ? (p.points as unknown as number[][]) : [];
  if (p.type === "polymesh" && p.vertices?.length) {
    const lo:V3=[Infinity,Infinity,Infinity], hi:V3=[-Infinity,-Infinity,-Infinity];
    for (const point of p.vertices) for (const k of [0,1,2] as const) {
      lo[k]=Math.min(lo[k],point[k]!); hi[k]=Math.max(hi[k],point[k]!);
    }
    return {c:lo.map((v,i)=>(v+hi[i]!)/2) as V3,h:lo.map((v,i)=>(hi[i]!-v)/2) as V3};
  }
  // a free-form solid: its analytic bounds (exact for placed primitives, conservative through blends and modifiers)
  if (p.type === "sdf" && p.sdf && !p.base) {
    const b = sdfAabb(p.sdf) as [number[], number[]] | null;
    if (b && b[0].every((v, i) => Number.isFinite(v) && Number.isFinite(b[1][i]!))) return { c: [0, 1, 2].map((i) => (b[0][i]! + b[1][i]!) / 2) as V3, h: [0, 1, 2].map((i) => Math.max(1e-3, (b[1][i]! - b[0][i]!) / 2)) as V3 };
  }
  // a lathe: its profile [radius, y] spun about +y
  if (p.type === "lathe" && pts.length > 1) {
    const r = Math.max(...pts.map((q) => Math.abs(q[0] ?? 0))), y0 = Math.min(...pts.map((q) => q[1] ?? 0)), y1 = Math.max(...pts.map((q) => q[1] ?? 0));
    return { c: [0, (y0 + y1) / 2, 0], h: [r, Math.max(1e-3, (y1 - y0) / 2), r] };
  }
  // an extruded outline [x, y], centred on its depth along +z
  if (p.type === "extrude" && pts.length > 2) {
    const x0 = Math.min(...pts.map((q) => q[0] ?? 0)), x1 = Math.max(...pts.map((q) => q[0] ?? 0)), y0 = Math.min(...pts.map((q) => q[1] ?? 0)), y1 = Math.max(...pts.map((q) => q[1] ?? 0));
    const d = (typeof p.depth === "number" ? p.depth : 0.5) / 2 + (typeof p.bevel === "number" ? p.bevel : 0);
    return { c: [(x0 + x1) / 2, (y0 + y1) / 2, 0], h: [Math.max(1e-3, (x1 - x0) / 2), Math.max(1e-3, (y1 - y0) / 2), d] };
  }
  // a tube or ribbon: its path, thickened
  if ((p.type === "tube" || p.type === "stream" || p.type === "ribbon") && pts.length > 1) {
    const s = (p.size ?? []) as number[], rad = p.type === "ribbon" ? Math.max((s[0] ?? 2) / 2, s[1] ?? 0.12) : (s[0] ?? 0.05);
    const lo = [0, 1, 2].map((k) => Math.min(...pts.map((q) => q[k] ?? 0)) - rad), hi = [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k] ?? 0)) + rad);
    return { c: [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2], h: [(hi[0]! - lo[0]!) / 2, (hi[1]! - lo[1]!) / 2, (hi[2]! - lo[2]!) / 2] };
  }
  if (p.type === "loft" && Array.isArray(p.sections) && p.sections.length > 1) {
    const b = sectionBox(p.sections);
    return { c: [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2, 0], h: [Math.max(1e-3, (b.hi[0] - b.lo[0]) / 2), Math.max(1e-3, (b.hi[1] - b.lo[1]) / 2), Math.max(1e-3, b.hi[2])] };
  }
  if (p.type === "loft" && Array.isArray(p.stations) && p.stations.length > 1) {
    const st = p.stations as number[][], x0 = Math.min(...st.map((q) => q[0]!)), x1 = Math.max(...st.map((q) => q[0]!));
    const y0 = Math.min(...st.map((q) => (q[3] ?? 0) - (q[2] ?? 0) / 2)), y1 = Math.max(...st.map((q) => (q[3] ?? 0) + (q[2] ?? 0) / 2)), z = Math.max(...st.map((q) => (q[1] ?? 0) / 2));
    return { c: [(x0 + x1) / 2, (y0 + y1) / 2, 0], h: [(x1 - x0) / 2, (y1 - y0) / 2, z] };
  }
  return { c: [0, 0, 0], h: halfExtents(p) };
}
/** Centre of mass of a uniform solid: a loft's is its cross-section-area-weighted centroid; a symmetric primitive's is its centre. */
function comOf(p: Scene3DPart): V3 {
  // section loft: each station's outline (half outline mirrored) is a polygon; the shoelace formula gives its area A(x) and centroid
  // height ybar(x); the solid's centroid is (int x A dx / int A dx, int ybar A dx / int A dx, 0), integrated by trapezoids over stations
  if (p.type === "loft" && Array.isArray(p.sections) && p.sections.length > 1) {
    const sec = p.sections.map(([x, half]) => {
      const poly = [...half.map((q) => [q[0] ?? 0, q[1] ?? 0]), ...half.slice().reverse().map((q) => [-(q[0] ?? 0), q[1] ?? 0])];
      let a2 = 0, cy = 0;
      for (let k = 0; k < poly.length; k++) { const [x0, y0] = poly[k]!, [x1, y1] = poly[(k + 1) % poly.length]!, c = x0! * y1! - x1! * y0!; a2 += c; cy += (y0! + y1!) * c; }
      const A = Math.abs(a2) / 2;
      return { x, A, y: Math.abs(a2) > 1e-12 ? cy / (3 * a2) : (half[0]?.[1] ?? 0) };
    }).sort((a, b) => a.x - b.x);
    let m = 0, mx = 0, my = 0;
    for (let k = 0; k < sec.length - 1; k++) {
      const a = sec[k]!, b = sec[k + 1]!, dx = b.x - a.x, seg = ((a.A + b.A) / 2) * dx;
      m += seg; mx += seg * (a.x + b.x) / 2; my += ((a.A * a.y + b.A * b.y) / 2) * dx;
    }
    if (m > 1e-9) return [mx / m, my / m, 0];
  }
  if (p.type === "loft" && Array.isArray(p.stations) && p.stations.length > 1) {
    const st = (p.stations as number[][]).slice().sort((a, b) => a[0]! - b[0]!);
    let m = 0, mx = 0, my = 0;
    for (let i = 0; i < st.length - 1; i++) {
      const a = st[i]!, b = st[i + 1]!, dx = b[0]! - a[0]!, aa = (a[1] ?? 0) * (a[2] ?? 0), ab = (b[1] ?? 0) * (b[2] ?? 0), seg = ((aa + ab) / 2) * dx;
      m += seg; mx += seg * (a[0]! + b[0]!) / 2; my += seg * ((a[3] ?? 0) + (b[3] ?? 0)) / 2;
    }
    if (m > 1e-9) return [mx / m, my / m, 0];
  }
  return boxOf(p).c;
}

/** Where a part's anchor is, in its own (unscaled) frame. */
export function localAnchor(p: Scene3DPart, name: AnchorName): V3 {
  const { c, h } = boxOf(p), ax = mainAxis(shapeOf(p));
  if (name === "center") return [c[0], c[1], c[2]];
  if (name === "com") return comOf(p);
  // a loft's ends are its first and last sections' centres (the nose tip is where the nose is, not at the box's mid-height)
  if ((name === "start" || name === "end") && p.type === "loft" && Array.isArray(p.stations) && p.stations.length > 1) {
    const st = (p.stations as number[][]).slice().sort((x, y) => x[0]! - y[0]!), q = name === "end" ? st[st.length - 1]! : st[0]!;
    return [q[0]!, q[3] ?? 0, 0];
  }
  if (name === "start" || name === "end") { const s = name === "end" ? 1 : -1; return [c[0] + ax[0] * h[0] * s, c[1] + ax[1] * h[1] * s, c[2] + ax[2] * h[2] * s]; }
  if (name === "rim") return [c[0] + h[0], c[1], c[2]];
  // a face, or an edge / corner made of faces ("top-front-left"): each named direction moves to that side of the box, once per axis
  const out: V3 = [c[0], c[1], c[2]], used = [false, false, false];
  for (const word of name.split("-")) {
    const d = LOCAL_DIR[word];
    if (!d) continue;
    const k = d[0] ? 0 : d[1] ? 1 : 2;
    if (used[k]) continue;
    used[k] = true;
    out[k] = c[k]! + d[k]! * h[k]!;
  }
  return out;
}

export interface WorldFrame { pos: V3; quat: Q4; scale: V3 }

const scaleOf = (p: Scene3DPart): V3 => (Array.isArray(p.scale) ? (p.scale as V3) : typeof p.scale === "number" ? [p.scale, p.scale, p.scale] : [1, 1, 1]);
const quatOf = (p: Scene3DPart): Q4 => (p.quat && p.quat.length === 4 ? (p.quat as Q4) : eulerToQuat((p.rot ?? [0, 0, 0]) as V3));

/**
 * World frames for parts whose own placement is known (numeric pos), composing parent chains. Parts still waiting on an anchor are absent.
 * `resolved: true` for parts that already went through the hierarchy pass (their pos / quat ARE world; `parent` is only structure).
 */
export function worldFrames(parts: Scene3DPart[], pending: Set<string> = new Set(), resolved = false): Map<string, WorldFrame> {
  if (resolved) return new Map(parts.map((p) => [p.id, { pos: (p.pos ?? [0, 0, 0]) as V3, quat: quatOf(p), scale: scaleOf(p) }]));
  const byId = new Map(parts.map((p) => [p.id, p]));
  const out = new Map<string, WorldFrame>();
  const visit = (p: Scene3DPart, guard: number): WorldFrame | null => {
    const hit = out.get(p.id);
    if (hit) return hit;
    if (pending.has(p.id) || guard > parts.length) return null;
    const lp = (p.pos ?? [0, 0, 0]) as V3, lq = quatOf(p), sc = scaleOf(p);
    let f: WorldFrame;
    const parent = p.parent ? byId.get(p.parent) : undefined;
    if (parent && parent !== p) {
      const pw = visit(parent, guard + 1);
      if (!pw) return null;
      f = { pos: add(pw.pos, rotateVec(pw.quat, lp)), quat: qMul(pw.quat, lq), scale: sc };
    } else f = { pos: lp, quat: lq, scale: sc };
    out.set(p.id, f);
    return f;
  };
  for (const p of parts) visit(p, 0);
  return out;
}

/**
 * A part's orientation BEFORE attachments resolve, the way they will resolve it: "axis" points the main axis (replacing rot), "roll"
 * twists about it. Frame inference and world-to-local conversion must use this, or a hub written "axis":"x" turns its children
 * a second time once its axis is applied.
 */
export function orientedQuat(p: Scene3DPart): Q4 {
  const ax = p.axis !== undefined && p.axis !== "self" && !p.span ? parseAxis(p.axis) : null;
  let q = ax ? qFromTo(mainAxis(shapeOf(p)), ax) : quatOf(p);
  const roll = typeof p.roll === "number" ? p.roll : 0;
  if (roll) q = qMul(qAxisAngle(rotateVec(q, mainAxis(shapeOf(p))), (roll * Math.PI) / 180), q);
  return q;
}

/** A world-space anchor of a placed part. */
export function anchorPoint(p: Scene3DPart, f: WorldFrame, name: AnchorName): V3 {
  const l = localAnchor(p, name);
  return add(f.pos, rotateVec(f.quat, [l[0] * f.scale[0], l[1] * f.scale[1], l[2] * f.scale[2]]));
}

export type PointRef = V3 | string | { at: string; offset?: V3 };

const REF = /^@?([a-z0-9][a-z0-9_-]{0,39})(?:\.(center|com|start|end|rim|(?:top|bottom|left|right|front|back)(?:-(?:top|bottom|left|right|front|back)){0,2}))?$/;

/** Parse "@id.anchor", "id.anchor", "@id" (centre) or { at, offset }. Null when it is not a reference. */
export function parseRef(v: unknown): { id: string; anchor: AnchorName; offset: V3 } | null {
  const raw = typeof v === "string" ? v : v && typeof v === "object" && !Array.isArray(v) && typeof (v as { at?: unknown }).at === "string" ? (v as { at: string }).at : null;
  if (raw === null) return null;
  const m = REF.exec(raw.trim().toLowerCase().replace(/\s+/g, "-"));
  if (!m) return null;
  const off = v && typeof v === "object" && Array.isArray((v as { offset?: unknown }).offset) ? ((v as { offset: unknown[] }).offset.slice(0, 3).map((x) => (typeof x === "number" && Number.isFinite(x) ? Math.max(-200, Math.min(200, x)) : 0)) as V3) : ([0, 0, 0] as V3);
  return { id: m[1]!, anchor: (m[2] as AnchorName) ?? "center", offset: off };
}

const numV3 = (v: unknown): V3 | null => (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((x) => typeof x === "number" && Number.isFinite(x)) ? [v[0], v[1], v[2]] as V3 : null);

/** Parse an axis: "x" | "y" | "z" | "-x"... | [x,y,z]. "self" is handled by the caller. */
export function parseAxis(v: unknown): V3 | null {
  if (typeof v === "string") {
    const m = /^([+-]?)([xyz])$/.exec(v.trim().toLowerCase());
    if (!m) return null;
    const s = m[1] === "-" ? -1 : 1, i = "xyz".indexOf(m[2]!);
    const out: V3 = [0, 0, 0]; out[i] = s; return out;
  }
  const n = numV3(v);
  return n && len(n) > 1e-9 ? norm(n) : null;
}

/** The authoring fields this module resolves (kept off the final parts). */
export interface Mate {
  target: string;
  source: AnchorName;
  /** Translation in the target frame, in scene units. */
  offset?: V3;
  /** Orientation in the target frame, xyzw. */
  rotation?: Q4;
}
export interface Attachments {
  mate?: Mate;
  at?: PointRef;
  span?: [PointRef, PointRef];
  axis?: V3 | string;
  roll?: number;
  pivotRef?: PointRef;
  animAxis?: V3 | string;
}

const resolvePoint = (ref: PointRef, byId: Map<string, Scene3DPart>, frames: Map<string, WorldFrame>): V3 | null | "wait" => {
  const n = numV3(ref);
  if (n) return n;
  const r = parseRef(ref);
  if (!r) return null;
  const target = byId.get(r.id);
  if (!target) return null;
  const f = frames.get(r.id);
  if (!f) return "wait";
  return add(anchorPoint(target, f, r.anchor), r.offset);
};

/** Fill the size component that runs along the main axis so the part is exactly `length` long. */
function setLength(p: Scene3DPart, length: number): void {
  const t = shapeOf(p);
  const s = [...(sizeOf(p).length ? sizeOf(p) : [])];
  const L = Math.max(0.001, length);
  if (t === "pipe" || t === "spring") { s[2] = L; }
  else if (t === "cylinder") { s[0] = s[0] ?? 0.05; s[1] = s[1] ?? s[0]; s[2] = L; }
  else if (t === "capsule") { s[0] = s[0] ?? 0.05; s[1] = Math.max(0.001, L - 2 * (s[0] as number)); }
  else if (t === "cone") { s[0] = s[0] ?? 0.1; s[1] = L; }
  else if (t === "box") { s[0] = s[0] ?? 0.05; s[1] = L; s[2] = s[2] ?? s[0]; }
  else if (t === "arrow") { p.dir = [0, L, 0]; return; }
  else return;
  if (p.type === "sdf" || p.type === "mesh") { if (p.base) p.base = { ...p.base, size: s.map((v) => round(v as number)) }; }
  else p.size = s.map((v) => round(v as number));
}

export interface AnchorReport { id: string; message: string }

/**
 * Placement in dependency order (Kahn's topological sort over parent, "at", "span" and "mate" references), so declaration order never
 * changes the result. Each part is evaluated once, after everything it depends on has a world frame.
 *
 * Coordinate contract (the scene's declared `space`; nothing is inferred from positions, names or geometry):
 *   world = false ("local", the three.js convention): numeric pos / rot / quat are in the parent's frame.
 *   world = true:  numeric pos / rot / quat (and anim pivots) are scene coordinates, converted here with the parent's resolved frame:
 *                  p_local = R(q_P)^-1 (x_w - P_w),  q_local = q_P^-1 q_w.
 *   world = a set of part ids: those parts are read in world terms, the rest locally.
 * Anchors, spans, mates and "axis" are world statements in both modes. Results are written as plain parent-local pos / quat / size.
 * A part whose dependencies never resolve (a cycle, a missing or unresolvable reference) is listed in `unresolved`: it is never
 * placed at a guessed position.
 */
export function resolveAttachments(parts: Scene3DPart[], attach: Map<string, Attachments>, world: boolean | ReadonlySet<string> = false): { parts: Scene3DPart[]; report: AnchorReport[]; unresolved: Set<string>; frames: Map<string, WorldFrame> } {
  const inWorld = (id: string) => (typeof world === "boolean" ? world : world.has(id));
  const out = parts.map((p) => ({ ...p }));
  const byId = new Map(out.map((p) => [p.id, p]));
  const report: AnchorReport[] = [];
  const frames = new Map<string, WorldFrame>();
  const waiting = new Map<string, Scene3DPart[]>();
  const count = new Map<string, number>();
  const ready: Scene3DPart[] = [];
  for (const p of out) {
    const a = attach.get(p.id);
    const deps = new Set<string>();
    if (p.parent && byId.has(p.parent)) deps.add(p.parent);
    for (const ref of [a?.at, a?.mate?.target, ...(a?.span ?? [])]) {
      const id = parseRef(ref)?.id;
      if (id && byId.has(id)) deps.add(id);
    }
    count.set(p.id, deps.size);
    if (!deps.size) ready.push(p);
    for (const id of deps) {
      const list = waiting.get(id) ?? [];
      list.push(p);
      waiting.set(id, list);
    }
  }
  for (const p of ready) {
      const a = attach.get(p.id) ?? {};
      if (p.parent && !byId.has(p.parent)) { report.push({ id: p.id, message: `${p.id}: parent "${p.parent}" is not a part, so it and everything attached to it was not placed` }); continue; }
      const parentFrame = p.parent ? frames.get(p.parent) : undefined;
      let worldPos: V3 | null = null, worldQuat: Q4 | null = null, wait = false, failed = false;
      const world = inWorld(p.id);
      if (world && parentFrame) {
        worldPos = (p.pos ?? [0, 0, 0]) as V3;
        worldQuat = quatOf(p);
        if (p.anim?.pivot) p.anim = { ...p.anim, pivot: rv(rotateVec(qConj(parentFrame.quat), sub(p.anim.pivot as V3, parentFrame.pos))) };
      }
      // the part's authored orientation in scene coordinates (what "roll" turns when nothing else orients it)
      const authoredWorldQuat = world || !parentFrame ? quatOf(p) : qMul(parentFrame.quat, quatOf(p));
      if (a.span) {
        const A = resolvePoint(a.span[0], byId, frames), B = resolvePoint(a.span[1], byId, frames);
        if (A === "wait" || B === "wait") wait = true;
        else if (A && B) {
          const d = sub(B, A), L = len(d);
          if (L <= 1e-9) report.push({id:p.id,message:"Span endpoints must be distinct"});
          worldPos = mul(add(A, B), 0.5);
          worldQuat = qFromTo(mainAxis(shapeOf(p)), L > 1e-9 ? d : mainAxis(shapeOf(p)));
          setLength(p, L);
        } else { report.push({ id: p.id, message: `${p.id}: span endpoint not found` }); failed = true; }
      }
      if (!wait && a.at !== undefined && !a.span && !a.mate) {
        const P = resolvePoint(a.at, byId, frames);
        if (P === "wait") wait = true;
        else if (P) worldPos = P;
        else { report.push({ id: p.id, message: `${p.id}: "${typeof a.at === "string" ? a.at : JSON.stringify(a.at)}" is not a known anchor (use "@id.center|start|end|top|bottom|left|right|front|back|rim")` }); failed = true; }
      }
      if (wait || failed) continue;
      if (a.axis !== undefined && !a.span && !a.mate) {
        const ax = parseAxis(a.axis);
        if (ax) worldQuat = qFromTo(mainAxis(shapeOf(p)), ax);
      }
      if (a.roll) {
        const base = worldQuat ?? authoredWorldQuat;
        worldQuat = qMul(qAxisAngle(rotateVec(base, mainAxis(shapeOf(p))), (a.roll * Math.PI) / 180), base);
      }
      if (a.mate && !a.span) {
        const ref = parseRef(a.mate.target);
        const target = ref && byId.get(ref.id), frame = ref && frames.get(ref.id);
        if (!target || !frame || !ref) {
          report.push({ id: p.id, message: `${p.id}: mate target "${a.mate.target}" does not exist` });
          continue;
        }
        worldQuat = qMul(frame.quat, a.mate.rotation ?? [0, 0, 0, 1]);
        const dest = add(anchorPoint(target, frame, ref.anchor), rotateVec(frame.quat, a.mate.offset ?? [0, 0, 0]));
        const src = anchorPoint(p, {pos: [0,0,0], quat: worldQuat, scale: scaleOf(p)}, a.mate.source);
        worldPos = sub(dest, src);
      }
      // axis/span orientations are in WORLD space; express them in the parent's frame
      if (worldPos) p.pos = rv(parentFrame ? rotateVec(qConj(parentFrame.quat), sub(worldPos, parentFrame.pos)) : worldPos);
      if (worldQuat) { const q = parentFrame ? qMul(qConj(parentFrame.quat), worldQuat) : worldQuat; p.quat = [round(q[0]), round(q[1]), round(q[2]), round(q[3])]; delete p.rot; }
      const pos = (p.pos ?? [0,0,0]) as V3;
      const quat = quatOf(p);
      const composed = parentFrame ? qMul(parentFrame.quat, quat) : quat, qn = Math.hypot(...composed) || 1;
      frames.set(p.id, {
        pos: parentFrame ? add(parentFrame.pos, rotateVec(parentFrame.quat, pos)) : pos,
        quat: [composed[0] / qn, composed[1] / qn, composed[2] / qn, composed[3] / qn],
        scale: scaleOf(p)
      });
      for (const child of waiting.get(p.id) ?? []) {
        const left = count.get(child.id)! - 1;
        count.set(child.id, left);
        if (!left) ready.push(child);
      }
  }
  const unresolved = new Set<string>();
  for (const p of out) if (!frames.has(p.id)) {
    unresolved.add(p.id);
    if (!report.some((r) => r.id === p.id)) report.push({ id: p.id, message: `${p.id}: its placement depends on a part that is never placed (a cycle, or a reference that does not resolve)` });
  }
  for (const p of out) {
    const a = attach.get(p.id);
    if (!a) continue;
    // A part moved by the timeline (no looping anim) hinges at its pivot too: the anchor becomes "pivotLocal", the pivot in the part's
    // own axes, which keyframed rotation turns about (before, the anchor was ignored and the part turned about its centre).
    if (!p.anim) {
      if (a.pivotRef !== undefined && !p.pivotLocal) {
        const P = resolvePoint(a.pivotRef, byId, frames), own = frames.get(p.id);
        if (P && P !== "wait" && own) p.pivotLocal = rv(rotateVec(qConj(own.quat), sub(P, own.pos)));
        else report.push({ id: p.id, message: `${p.id}: pivot anchor not found` });
      }
      continue;
    }
    const parentFrame = p.parent ? frames.get(p.parent) : undefined;
    const toLocal = (w: V3) => (parentFrame ? rotateVec(qConj(parentFrame.quat), sub(w, parentFrame.pos)) : w);
    if (a.pivotRef !== undefined) {
      const P = resolvePoint(a.pivotRef, byId, frames);
      if (P && P !== "wait") p.anim = { ...p.anim, pivot: rv(toLocal(P)) };
      else report.push({ id: p.id, message: `${p.id}: pivot anchor not found` });
    }
  }
  return { parts: out, report, unresolved, frames };
}

/** The world spin axis of a part's anim ("self" = its own main axis), or null when the anim has no axis. */
export function worldAnimAxis(p: Scene3DPart, axisIn: unknown, frame: WorldFrame | undefined): V3 | null {
  if (axisIn === "self") return norm(rotateVec(frame ? frame.quat : quatOf(p), mainAxis(shapeOf(p))));
  return parseAxis(axisIn);
}

/** Measurements an agent can read before editing: length along the main axis, the axis direction, both ends and the centre, in world space. */
export interface PartMeasure {
  id: string;
  type: string;
  center: V3;
  axis: V3;
  length: number;
  start: V3;
  end: V3;
  /** The part's own dimensions (its box, before rotation). */
  size: V3;
  /** World axis-aligned bounds [min, max] after rotation and scale: how much room it really takes. */
  bounds: [V3, V3];
  anchors: Record<AnchorName, V3>;
}

/** Measure FINAL scene parts (positions already in world space, as `normalizeScene3D` returns them). */
export function measureParts(parts: Scene3DPart[]): PartMeasure[] {
  const frames = worldFrames(parts, new Set(), true);
  return parts.map((p) => {
    const f = frames.get(p.id) ?? { pos: (p.pos ?? [0, 0, 0]) as V3, quat: quatOf(p), scale: scaleOf(p) };
    const { c: lc, h } = boxOf(p), ax = mainAxis(shapeOf(p));
    const anchors = Object.fromEntries(ANCHOR_NAMES.map((n) => [n, rv(anchorPoint(p, f, n))])) as Record<AnchorName, V3>;
    const axisW = norm(rotateVec(f.quat, ax));
    // the main axis's index (x for a loft, z for a torus or extrude, y otherwise): the part's length is measured along it
    const k = ax[0] === 1 ? 0 : ax[2] === 1 ? 2 : 1;
    const e: V3 = [0, 0, 0];
    for (let c = 0; c < 3; c++) { const col = rotateVec(f.quat, [c === 0 ? 1 : 0, c === 1 ? 1 : 0, c === 2 ? 1 : 0]); const hh = h[c]! * Math.abs(f.scale[c]!); e[0] += Math.abs(col[0]) * hh; e[1] += Math.abs(col[1]) * hh; e[2] += Math.abs(col[2]) * hh; }
    // the box's true centre in the world (a loft's box is offset from its origin)
    const wc = add(f.pos, rotateVec(f.quat, [lc[0] * f.scale[0]!, lc[1] * f.scale[1]!, lc[2] * f.scale[2]!]));
    const bounds: [V3, V3] = [rv(sub(wc, e)), rv(add(wc, e))];
    return { id: p.id, type: shapeOf(p), bounds, center: rv(wc), axis: rv(axisW), length: round(2 * h[k]! * Math.abs(f.scale[k]!)), start: anchors.start!, end: anchors.end!, size: rv([2 * h[0] * Math.abs(f.scale[0]), 2 * h[1] * Math.abs(f.scale[1]), 2 * h[2] * Math.abs(f.scale[2])]), anchors };
  });
}
