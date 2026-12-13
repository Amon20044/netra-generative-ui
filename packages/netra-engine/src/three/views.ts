/**
 * Eyes for a text model: the scene rendered as three orthographic character pictures (front, side, top), with a legend.
 * Every part's oriented box is projected and filled (nearest part wins), so orientation mistakes are visible: fins lying flat instead of
 * standing radially, a wheel lying down, an arm floating beside the body. Pure and fast (no browser).
 */
import { normalizeScene3D, type Scene3DPart } from "./spec.js";
import { halfExtents, worldFrames } from "./anchors.js";
import { rotateVec } from "./ops.js";

type V3 = [number, number, number];
type V2 = [number, number];

const VIEWS = {
  front: { name: "FRONT (looking along -z: x right, y up)", u: 0, v: 1, depth: 2, sign: 1 },
  side: { name: "SIDE (looking along -x: z left-to-right, y up)", u: 2, v: 1, depth: 0, sign: -1 },
  top: { name: "TOP (looking down: x right, z down)", u: 0, v: 2, depth: 1, sign: 1 },
} as const;

function corners(p: Scene3DPart, pos: V3, quat: [number, number, number, number], scale: V3): V3[] {
  const h = halfExtents(p), out: V3[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const l: V3 = [sx * h[0] * Math.abs(scale[0]), sy * h[1] * Math.abs(scale[1]), sz * h[2] * Math.abs(scale[2])];
    const r = rotateVec(quat, l);
    out.push([pos[0] + r[0], pos[1] + r[1], pos[2] + r[2]]);
  }
  return out;
}

/** Convex hull (monotone chain) of 2D points. */
function hull(pts: V2[]): V2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: V2, a: V2, b: V2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: V2[] = [], up: V2[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2]!, lo[lo.length - 1]!, q) <= 0) lo.pop(); lo.push(q); }
  for (const q of [...p].reverse()) { while (up.length >= 2 && cross(up[up.length - 2]!, up[up.length - 1]!, q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const inside = (poly: V2[], x: number, y: number): boolean => {
  if (poly.length < 3) return false;
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const c = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    if (Math.abs(c) < 1e-12) continue;
    const s = c > 0 ? 1 : -1;
    if (sign === 0) sign = s; else if (s !== sign) return false;
  }
  return true;
};

export interface TextViews {
  text: string;
  legend: Record<string, string>;
  cell: number;
}

/** Render a scene (or spec) as front / side / top character views. `cols` sets the width of each view. */
export function textViews(input: unknown, cols = 56): TextViews {
  const spec = normalizeScene3D(input);
  const parts = (spec?.parts ?? []).filter((p) => !["plane", "tube", "stream"].includes(p.type)).slice(0, 160);
  if (!parts.length) return { text: "(nothing to draw)", legend: {}, cell: 0 };
  const frames = worldFrames(parts, new Set(), true);
  // one letter per group (or id), in order of appearance
  const legend: Record<string, string> = {}, letterOf = new Map<string, string>();
  const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const boxes = parts.map((p) => {
    const f = frames.get(p.id)!;
    const key = p.group ?? p.id;
    if (!letterOf.has(key)) { const ch = ALPHA[letterOf.size % ALPHA.length]!; letterOf.set(key, ch); legend[ch] = key; }
    return { ch: letterOf.get(key)!, pts: corners(p, f.pos, f.quat, f.scale) };
  });
  const all = boxes.flatMap((b) => b.pts);
  const lo: V3 = [0, 1, 2].map((k) => Math.min(...all.map((q) => q[k]!))) as V3, hi: V3 = [0, 1, 2].map((k) => Math.max(...all.map((q) => q[k]!))) as V3;
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-3);
  const cell = span / cols; // metres per character column (characters are ~2x taller than wide: rows use 2*cell)
  const out: string[] = [];
  for (const view of Object.values(VIEWS)) {
    const W = Math.max(4, Math.ceil((hi[view.u] - lo[view.u]) / cell) + 1), H = Math.max(2, Math.ceil((hi[view.v] - lo[view.v]) / (cell * 2)) + 1);
    const grid = Array.from({ length: H }, () => Array(W).fill("."));
    const depthBuf = Array.from({ length: H }, () => Array(W).fill(-Infinity));
    for (const b of boxes) {
      const poly = hull(b.pts.map((q) => [q[view.u], q[view.v]] as V2));
      const near = Math.max(...b.pts.map((q) => q[view.depth] * view.sign));
      const minU = Math.min(...poly.map((q) => q[0])), maxU = Math.max(...poly.map((q) => q[0])), minV = Math.min(...poly.map((q) => q[1])), maxV = Math.max(...poly.map((q) => q[1]));
      for (let r = 0; r < H; r++) {
        // row 0 is the top of the picture (high v), except the top view where z grows downward
        const vv = view === VIEWS.top ? lo[view.v] + (r + 0.5) * cell * 2 : hi[view.v] - (r + 0.5) * cell * 2;
        if (vv < minV - cell || vv > maxV + cell) continue;
        for (let c = 0; c < W; c++) {
          const uu = lo[view.u] + (c + 0.5) * cell;
          if (uu < minU - cell || uu > maxU + cell) continue;
          const hit = inside(poly, uu, vv) || (maxU - minU < cell && Math.abs(uu - (minU + maxU) / 2) < cell / 2 && vv >= minV && vv <= maxV) || (maxV - minV < cell * 2 && Math.abs(vv - (minV + maxV) / 2) < cell && uu >= minU && uu <= maxU);
          if (hit && near >= depthBuf[r]![c]!) { depthBuf[r]![c] = near; grid[r]![c] = b.ch; }
        }
      }
    }
    out.push(`${view.name}\n${grid.map((row) => row.join("")).join("\n")}`);
  }
  const fmt = (v: number) => Math.round(v * 100) / 100;
  const header = `scale: 1 column = ${fmt(cell)} m, 1 row = ${fmt(cell * 2)} m; bounds x ${fmt(lo[0])}..${fmt(hi[0])}, y ${fmt(lo[1])}..${fmt(hi[1])}, z ${fmt(lo[2])}..${fmt(hi[2])}`;
  const legendLine = `legend: ${Object.entries(legend).map(([ch, g]) => `${ch}=${g}`).join(" ")}`;
  return { text: `${header}\n${legendLine}\n\n${out.join("\n\n")}`, legend, cell };
}
