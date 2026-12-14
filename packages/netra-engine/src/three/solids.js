/**
 * Headless solids: a closed, welded, outward-wound triangle mesh for every Scene3D part type, in the part's own frame
 * (scene units, +Y up), with the browser engine's defaults and proportions. Plain math only (no THREE, no DOM), so a
 * server, a CLI, a test or an agent tool can export, measure and validate exactly what the viewer draws.
 *
 * A mesh is { p: [x, y, z, ...], i: [a, b, c, ...] }. Open surfaces (plane, ring) come back two-sided with `sheet: true`.
 */
import { revolve, boxMeshT, roundedBoxMesh, sphereMeshT, cylinderMeshT, capsuleMeshT, torusMeshT, triangulate2D, transformMesh, mergeMeshes, unionAll, meshVolume, rotMat, exactSdf } from "./csg.js";
import { fbm, sectionLoft } from "./math.js";
import { profileCut, compileSdf, meshSdf, sdfAabb } from "./sdf.js";
import { buildMesh } from "./meshkit.js";

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const M = (p, i) => ({ p: p || [], i: i || [] });
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-300 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]; };
export const SOLID_LIMITS = { maxPathPoints: 96, maxSvg: 72000, maxTriangles: 3_000_000 };

function flip(m) { const i = m.i.slice(); for (let t = 0; t < i.length; t += 3) { const x = i[t + 1]; i[t + 1] = i[t + 2]; i[t + 2] = x; } return { ...m, i }; }
const outward = (m) => (meshVolume(m) < 0 ? flip(m) : m);

/** Merge vertices closer than tol (Euclidean, grid-hashed) and drop triangles that collapse. Keeps a closed mesh closed. */
export function weld(m, tol = 1e-9) {
  const cell = tol * 4, grid = new Map(), p = [], n = m.p.length / 3, remap = new Int32Array(n);
  const key = (x, y, z) => x + "," + y + "," + z;
  for (let k = 0; k < n; k++) {
    const x = m.p[3 * k], y = m.p[3 * k + 1], z = m.p[3 * k + 2];
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell), gz = Math.floor(z / cell);
    let id = -1;
    for (let dx = -1; dx <= 1 && id < 0; dx++) for (let dy = -1; dy <= 1 && id < 0; dy++) for (let dz = -1; dz <= 1 && id < 0; dz++) {
      const list = grid.get(key(gx + dx, gy + dy, gz + dz));
      if (list) for (const j of list) if (Math.hypot(p[3 * j] - x, p[3 * j + 1] - y, p[3 * j + 2] - z) <= tol) { id = j; break; }
    }
    if (id < 0) { id = p.length / 3; p.push(x, y, z); const kk = key(gx, gy, gz); (grid.get(kk) || grid.set(kk, []).get(kk)).push(id); }
    remap[k] = id;
  }
  const i = [];
  for (let t = 0; t < m.i.length; t += 3) { const a = remap[m.i[t]], b = remap[m.i[t + 1]], c = remap[m.i[t + 2]]; if (a !== b && b !== c && a !== c) i.push(a, b, c); }
  return { ...m, p, i };
}

// ------------------------------------------------------------------ curves (the same parametrisation the viewer's curves use)
/** A Catmull-Rom curve through points: "catmullrom" (uniform, with tension), "centripetal" or "chordal". Returns t -> point. */
export function catmullCurve(points, closed = false, type = "centripetal", tension = 0.5) {
  const P = points, l = P.length;
  const cubic = (x0, x1, t0, t1, w) => { const c2 = -3 * x0 + 3 * x1 - 2 * t0 - t1, c3 = 2 * x0 - 2 * x1 + t0 + t1; return x0 + t0 * w + c2 * w * w + c3 * w * w * w; };
  return (t) => {
    const pp = (l - (closed ? 0 : 1)) * t;
    let ip = Math.floor(pp), w = pp - ip;
    if (closed) ip += ip > 0 ? 0 : (Math.floor(Math.abs(ip) / l) + 1) * l;
    else if (w === 0 && ip === l - 1) { ip = l - 2; w = 1; }
    const p1 = P[ip % l], p2 = P[(ip + 1) % l];
    const p0 = closed || ip > 0 ? P[(ip - 1) % l] : sub(mul(P[0], 2), P[1]);
    const p3 = closed || ip + 2 < l ? P[(ip + 2) % l] : sub(mul(P[l - 1], 2), P[l - 2]);
    const out = [0, 0, 0];
    if (type === "centripetal" || type === "chordal") {
      const pw = type === "chordal" ? 0.5 : 0.25, d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
      let dt0 = Math.pow(d2(p0, p1), pw), dt1 = Math.pow(d2(p1, p2), pw), dt2 = Math.pow(d2(p2, p3), pw);
      if (dt1 < 1e-4) dt1 = 1; if (dt0 < 1e-4) dt0 = dt1; if (dt2 < 1e-4) dt2 = dt1;
      for (let k = 0; k < 3; k++) {
        const t1 = ((p1[k] - p0[k]) / dt0 - (p2[k] - p0[k]) / (dt0 + dt1) + (p2[k] - p1[k]) / dt1) * dt1;
        const t2 = ((p2[k] - p1[k]) / dt1 - (p3[k] - p1[k]) / (dt1 + dt2) + (p3[k] - p2[k]) / dt2) * dt1;
        out[k] = cubic(p1[k], p2[k], t1, t2, w);
      }
    } else for (let k = 0; k < 3; k++) out[k] = cubic(p1[k], p2[k], tension * (p2[k] - p0[k]), tension * (p3[k] - p1[k]), w);
    return out;
  };
}
/** Arc-length parametrisation of any curve t -> point: at(u) and tangentAt(u) for u in [0, 1], plus total length. */
export function arcLength(curve, divisions = 200) {
  const L = [0];
  let prev = curve(0);
  for (let k = 1; k <= divisions; k++) { const q = curve(k / divisions); L.push(L[k - 1] + len(sub(q, prev))); prev = q; }
  const total = L[divisions];
  const uToT = (u) => {
    const target = u * total;
    let lo = 0, hi = divisions;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (L[mid] < target) lo = mid + 1; else hi = mid; }
    const i = Math.max(0, lo - 1);
    if (L[i] === target || i >= divisions) return i / divisions;
    const seg = L[i + 1] - L[i];
    return (i + (seg > 0 ? (target - L[i]) / seg : 0)) / divisions;
  };
  const tangent = (t) => { const d = 1e-4, a = curve(Math.max(0, t - d)), b = curve(Math.min(1, t + d)); return norm(sub(b, a)); };
  return { total, at: (u) => curve(uToT(clamp(u, 0, 1))), tangentAt: (u) => tangent(uToT(clamp(u, 0, 1))) };
}
const rotateAbout = (v, axis, ang) => {
  const c = Math.cos(ang), s = Math.sin(ang), k = axis;
  const kv = cross(k, v), kd = dot(k, v);
  return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)];
};
/** Rotation-minimising frames along sampled tangents (the viewer's tube frames), with the closing twist spread evenly. */
export function transportFrames(T, closed = false) {
  const N = [], B = [];
  const t0 = T[0], ax = Math.abs(t0[0]), ay = Math.abs(t0[1]), az = Math.abs(t0[2]);
  const pick = ax <= ay && ax <= az ? [1, 0, 0] : ay <= az ? [0, 1, 0] : [0, 0, 1];
  const v = norm(cross(t0, pick));
  N[0] = cross(t0, v); B[0] = cross(t0, N[0]);
  for (let i = 1; i < T.length; i++) {
    N[i] = N[i - 1];
    const ax2 = cross(T[i - 1], T[i]);
    if (len(ax2) > Number.EPSILON) { const th = Math.acos(clamp(dot(T[i - 1], T[i]), -1, 1)); N[i] = rotateAbout(N[i - 1], norm(ax2), th); }
    B[i] = cross(T[i], N[i]);
  }
  if (closed && T.length > 1) {
    const last = T.length - 1;
    let th = Math.acos(clamp(dot(N[0], N[last]), -1, 1)) / last;
    if (dot(T[0], cross(N[0], N[last])) > 0) th = -th;
    for (let i = 1; i <= last; i++) { N[i] = rotateAbout(N[i], T[i], th * i); B[i] = cross(T[i], N[i]); }
  }
  return { N, B };
}
/** A round tube along sampled points with frames: closed loops join up, open tubes get flat end caps. */
export function sweepCircle(P, N, B, r, radial, closed) {
  const p = [], i = [], R = radial, rings = closed ? P.length - 1 : P.length;
  for (let k = 0; k < rings; k++) for (let j = 0; j < R; j++) {
    const v = (j / R) * Math.PI * 2, s = Math.sin(v), c = -Math.cos(v);
    p.push(P[k][0] + r * (c * N[k][0] + s * B[k][0]), P[k][1] + r * (c * N[k][1] + s * B[k][1]), P[k][2] + r * (c * N[k][2] + s * B[k][2]));
  }
  for (let k = 0; k < (closed ? rings : rings - 1); k++) {
    const k2 = (k + 1) % rings;
    for (let j = 0; j < R; j++) { const a = k * R + j, b = k2 * R + j, c = k2 * R + ((j + 1) % R), d = k * R + ((j + 1) % R); i.push(a, b, d, b, c, d); }
  }
  if (!closed) {
    const c0 = p.length / 3; p.push(...P[0]);
    for (let j = 0; j < R; j++) i.push(c0, j, (j + 1) % R);
    const c1 = p.length / 3, base = (rings - 1) * R; p.push(...P[rings - 1]);
    for (let j = 0; j < R; j++) i.push(c1, base + ((j + 1) % R), base + j);
  }
  return outward(M(p, i));
}

// ------------------------------------------------------------------ 2D sketches: SVG paths, offsets, extrusion
/** SVG path data -> subpaths of [x, y] points (curves flattened: `div` steps per Bezier, 2 x div per arc). */
export function parseSvgPath(d, div = 24) {
  const s = String(d || "").slice(0, SOLID_LIMITS.maxSvg), out = [];
  let k = 0, cur = [0, 0], start = [0, 0], path = null, cmd = "", lastCtl = null, lastCmd = "";
  const ws = () => { while (k < s.length && /[\s,]/.test(s[k])) k++; };
  const number = () => {
    ws(); const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(s.slice(k, k + 64));
    if (!m) throw new Error("bad number in svg path at " + k);
    k += m[0].length; return +m[0];
  };
  const flag = () => { ws(); const c = s[k]; if (c !== "0" && c !== "1") throw new Error("bad arc flag in svg path at " + k); k++; return c === "1"; };
  const moreNumbers = () => { ws(); return k < s.length && /[-+.\d]/.test(s[k]); };
  const push = (q) => { if (!path) { path = [cur.slice()]; out.push(path); } path.push(q); cur = q; };
  const bez = (pts) => { for (let j = 1; j <= div; j++) { const t = j / div; let q = pts.map((v) => v.slice()); while (q.length > 1) q = q.slice(1).map((v, n) => [q[n][0] + (v[0] - q[n][0]) * t, q[n][1] + (v[1] - q[n][1]) * t]); push(q[0]); } };
  const arc = (rx, ry, phi, large, sweep, x, y) => {
    const [x1, y1] = cur;
    if ((x1 === x && y1 === y)) return;
    rx = Math.abs(rx); ry = Math.abs(ry);
    if (rx < 1e-12 || ry < 1e-12) { push([x, y]); return; }
    const c = Math.cos((phi * Math.PI) / 180), sn = Math.sin((phi * Math.PI) / 180);
    const dx = (x1 - x) / 2, dy = (y1 - y) / 2, xp = c * dx + sn * dy, yp = -sn * dx + c * dy;
    const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
    if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
    const num2 = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, den = rx * rx * yp * yp + ry * ry * xp * xp;
    let co = Math.sqrt(Math.max(0, num2 / den)); if (large === sweep) co = -co;
    const cxp = (co * rx * yp) / ry, cyp = (-co * ry * xp) / rx;
    const cx = c * cxp - sn * cyp + (x1 + x) / 2, cy = sn * cxp + c * cyp + (y1 + y) / 2;
    const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
    const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
    let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
    if (!sweep && dt > 0) dt -= 2 * Math.PI; else if (sweep && dt < 0) dt += 2 * Math.PI;
    const steps = Math.max(2, 2 * div);
    for (let j = 1; j <= steps; j++) { const t = t1 + (dt * j) / steps, ex = rx * Math.cos(t), ey = ry * Math.sin(t); push(j === steps ? [x, y] : [c * ex - sn * ey + cx, sn * ex + c * ey + cy]); }
  };
  let guard = 0;
  while (k < s.length && guard++ < 100000) {
    ws(); if (k >= s.length) break;
    if (/[a-zA-Z]/.test(s[k])) cmd = s[k++];
    else if (!cmd) throw new Error("svg path must start with a command");
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), o = rel ? cur : [0, 0];
    let ctl = null;
    switch (C) {
      case "M": { const x = number() + o[0], y = number() + o[1]; path = [[x, y]]; out.push(path); cur = [x, y]; start = cur; cmd = rel ? "l" : "L"; break; }
      case "L": push([number() + o[0], number() + o[1]]); break;
      case "H": push([number() + o[0], cur[1]]); break;
      case "V": push([cur[0], number() + o[1]]); break;
      case "C": { const a = [number() + o[0], number() + o[1]], b = [number() + o[0], number() + o[1]], e = [number() + o[0], number() + o[1]]; bez([cur, a, b, e]); ctl = b; break; }
      case "S": { const a = lastCtl && /[CS]/.test(lastCmd) ? [2 * cur[0] - lastCtl[0], 2 * cur[1] - lastCtl[1]] : cur.slice(); const b = [number() + o[0], number() + o[1]], e = [number() + o[0], number() + o[1]]; bez([cur, a, b, e]); ctl = b; break; }
      case "Q": { const a = [number() + o[0], number() + o[1]], e = [number() + o[0], number() + o[1]]; bez([cur, a, e]); ctl = a; break; }
      case "T": { const a = lastCtl && /[QT]/.test(lastCmd) ? [2 * cur[0] - lastCtl[0], 2 * cur[1] - lastCtl[1]] : cur.slice(); const e = [number() + o[0], number() + o[1]]; bez([cur, a, e]); ctl = a; break; }
      case "A": { const rx = number(), ry = number(), phi = number(), lg = flag(), sw = flag(), x = number() + o[0], y = number() + o[1]; arc(rx, ry, phi, lg, sw, x, y); break; }
      case "Z": { if (path && path.length) { cur = start.slice(); } path = null; break; }
      default: throw new Error("unsupported svg command " + cmd);
    }
    lastCtl = ctl; lastCmd = C;
    if (C === "Z") { ws(); if (k < s.length && !/[a-zA-Z]/.test(s[k])) throw new Error("numbers after Z in svg path"); }
    else if (!moreNumbers() && k < s.length && !/[a-zA-Z]/.test(s[k])) throw new Error("unexpected character in svg path at " + k);
  }
  return out.map(cleanRing).filter((r) => r.length >= 3);
}
const area2D = (r) => { let a = 0; for (let j = 0, k = r.length - 1; j < r.length; k = j++) a += (r[k][0] - r[j][0]) * (r[k][1] + r[j][1]); return a / 2; };
function cleanRing(r) {
  const out = [];
  for (const q of r) { const x = +q[0], y = +q[1]; if (!Number.isFinite(x) || !Number.isFinite(y)) continue; const last = out[out.length - 1]; if (!last || Math.hypot(last[0] - x, last[1] - y) > 1e-9) out.push([x, y]); }
  while (out.length > 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 1e-9) out.pop();
  return out;
}
const inside2D = (r, x, y) => { let c = false; for (let j = 0, k = r.length - 1; j < r.length; k = j++) { const a = r[j], b = r[k]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
/** Closed rings -> shapes [{ outer (CCW), holes (CW) }] by nesting depth (even = solid, odd = hole), the even-odd fill rule. */
export function ringsToShapes(rings) {
  const R = rings.map(cleanRing).filter((r) => r.length >= 3 && Math.abs(area2D(r)) > 1e-12).map((r) => ({ r, a: Math.abs(area2D(r)) }));
  R.sort((a, b) => b.a - a.a);
  const probe = (r) => { const a = r[0], b = r[1], c = r[2]; return [(a[0] + b[0] + c[0]) / 3 * 1e-6 + a[0] * (1 - 1e-6), (a[1] + b[1] + c[1]) / 3 * 1e-6 + a[1] * (1 - 1e-6)]; };
  const parent = R.map(() => -1), depth = R.map(() => 0);
  for (let j = 0; j < R.length; j++) {
    const [x, y] = probe(R[j].r);
    for (let k = j - 1; k >= 0; k--) if (R[k].a > R[j].a && inside2D(R[k].r, x, y)) { parent[j] = k; depth[j] = depth[k] + 1; break; }
  }
  const shapes = [], at = new Map();
  R.forEach((it, j) => { if (depth[j] % 2 === 0) { const outer = area2D(it.r) > 0 ? it.r : it.r.slice().reverse(); at.set(j, shapes.length); shapes.push({ outer, holes: [] }); } });
  R.forEach((it, j) => { if (depth[j] % 2 === 1 && at.has(parent[j])) shapes[at.get(parent[j])].holes.push(area2D(it.r) < 0 ? it.r : it.r.slice().reverse()); });
  return shapes;
}
/** Offset a ring outward from the solid by s along miter vectors (capped like the viewer's bevel, so sharp corners never spike). */
function offsetRing(r, s) {
  if (!s) return r.map((q) => q.slice());
  const n = r.length;
  return r.map((q, j) => {
    const a = r[(j + n - 1) % n], b = r[(j + 1) % n];
    const e0 = [q[0] - a[0], q[1] - a[1]], e1 = [b[0] - q[0], b[1] - q[1]], l0 = Math.hypot(...e0) || 1, l1 = Math.hypot(...e1) || 1;
    const n0 = [e0[1] / l0, -e0[0] / l0], n1 = [e1[1] / l1, -e1[0] / l1];
    let mx = n0[0] + n1[0], my = n0[1] + n1[1];
    const ml = Math.hypot(mx, my);
    if (ml < 1e-9) { mx = n0[0]; my = n0[1]; } else { const cosH = (mx * n0[0] + my * n0[1]) / ml; const k = 1 / Math.max(cosH, 1e-6); mx = (mx / ml) * k; my = (my / ml) * k; }
    const l2 = mx * mx + my * my; if (l2 > 2) { const f = Math.sqrt(2 / l2); mx *= f; my *= f; }
    return [q[0] + mx * s, q[1] + my * s];
  });
}
/** Extrude shapes along +z from -depth/2 to depth/2; a bevel grows the outline by `bevel` and the depth by 2 x bevel, rounded in `segs` steps. */
export function extrudeShapes(shapes, depth, bevel = 0, segs = 3) {
  const all = [];
  for (const sh of shapes) {
    const outer = area2D(sh.outer) > 0 ? sh.outer : sh.outer.slice().reverse();
    const holes = (sh.holes || []).map((h) => (area2D(h) < 0 ? h : h.slice().reverse()));
    const contours = [outer, ...holes];
    const layers = [];
    if (bevel > 0) {
      for (let b = 0; b <= segs; b++) { const t = b / segs; layers.push([-depth / 2 - bevel * Math.cos((t * Math.PI) / 2), bevel * Math.sin((t * Math.PI) / 2)]); }
      for (let b = segs; b >= 0; b--) { const t = b / segs; layers.push([depth / 2 + bevel * Math.cos((t * Math.PI) / 2), bevel * Math.sin((t * Math.PI) / 2)]); }
    } else layers.push([-depth / 2, 0], [depth / 2, 0]);
    const p = [], i = [], per = contours.reduce((s, c) => s + c.length, 0);
    for (const [z, off] of layers) for (const c of contours) for (const q of offsetRing(c, off)) p.push(q[0], q[1], z);
    let base = 0;
    for (const c of contours) {
      for (let L = 0; L < layers.length - 1; L++) for (let j = 0; j < c.length; j++) {
        const j2 = (j + 1) % c.length, a = L * per + base + j, b = L * per + base + j2, aU = (L + 1) * per + base + j, bU = (L + 1) * per + base + j2;
        i.push(a, b, bU, a, bU, aU);
      }
      base += c.length;
    }
    const tris = triangulate2D(outer, holes);
    const top = (layers.length - 1) * per;
    for (let t = 0; t < tris.length; t += 3) { i.push(tris[t], tris[t + 2], tris[t + 1]); i.push(top + tris[t], top + tris[t + 1], top + tris[t + 2]); }
    all.push(M(p, i));
  }
  return outward(weld(mergeMeshes(all), 1e-10));
}

// ------------------------------------------------------------------ the part types
const segOf = (o, base, r) => (o.segments ? Math.max(8, 4 * Math.round(o.segments / 4)) : Math.max(8, Math.round(base * (o.quality || 1) * (r < 0.15 ? 0.45 : r < 0.5 ? 0.7 : 1))));
function sheet(m) { const i = m.i.slice(); for (let t = 0; t < m.i.length; t += 3) i.push(m.i[t], m.i[t + 2], m.i[t + 1]); return { p: m.p.slice(), i, sheet: true }; }
const turnAxis = (m, from, to) => {
  const f = norm(from), t = norm(to), c = dot(f, t);
  if (c > 1 - 1e-12) return m;
  let axis = cross(f, t); if (len(axis) < 1e-9) axis = Math.abs(f[0]) < 0.9 ? cross(f, [1, 0, 0]) : cross(f, [0, 1, 0]);
  axis = norm(axis); const ang = Math.acos(clamp(c, -1, 1)), p = [];
  for (let k = 0; k < m.p.length; k += 3) p.push(...rotateAbout([m.p[k], m.p[k + 1], m.p[k + 2]], axis, ang));
  return { ...m, p };
};
function frenetPath(points, closed, type, tension, segments) {
  const pts = points.slice(0, SOLID_LIMITS.maxPathPoints).map((q) => [clamp(num(q[0], 0), -200, 200), clamp(num(q[1], 0), -200, 200), clamp(num(q[2], 0), -200, 200)]);
  const curve = arcLength(catmullCurve(pts, closed, type, tension));
  const P = [], T = [];
  for (let k = 0; k <= segments; k++) { P.push(curve.at(k / segments)); T.push(curve.tangentAt(k / segments)); }
  return { P, T, total: curve.total };
}
/** The viewer's ribbon/stream frames: centripetal path, up vector carried along by minimal rotation. */
export function pathFrames(points, upHint, samples = 160) {
  const { P, T, total } = frenetPath(points, false, "centripetal", 0.5, samples);
  let up = norm(Array.isArray(upHint) ? upHint.map((v) => num(v, 0)) : [0, 1, 0]);
  up = sub(up, mul(T[0], dot(up, T[0])));
  if (dot(up, up) < 1e-8) { const ref = Math.abs(T[0][2]) > .9 ? [1,0,0] : [0,0,1]; up = sub(ref, mul(T[0], dot(T[0],ref))); }
  const U = [norm(up)];
  for (let k = 1; k <= samples; k++) {
    const a = T[k - 1], b = T[k], c = dot(a, b);
    let u = U[k - 1];
    if (c < 1 - 1e-12) { let ax = cross(a, b); if (len(ax) < 1e-12) ax = Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]); u = rotateAbout(u, norm(ax), Math.acos(clamp(c, -1, 1))); }
    u = sub(u, mul(b, dot(u, b)));
    U.push(dot(u, u) > 1e-10 ? norm(u) : U[k - 1]);
  }
  return { P, T, U, samples, length: total };
}
function loftMesh(stations, o = {}) {
  const st = (stations || []).filter((q) => Array.isArray(q) && q.length >= 3).slice(0, 64).map((q) => [+q[0] || 0, Math.max(0, +q[1] || 0), Math.max(0, +q[2] || 0), +q[3] || 0, q[4] === undefined ? 0.5 : clamp(+q[4], 0, 1)]);
  if (st.length < 2) return M();
  const sub2 = Math.max(1, Math.min(16, o.smooth === undefined ? 6 : o.smooth)), seg = Math.max(8, Math.min(96, o.seg || 40));
  const spline = (vals) => { const out = [], n = vals.length; for (let s = 0; s < n - 1; s++) { const p0 = vals[Math.max(0, s - 1)], p1 = vals[s], p2 = vals[s + 1], p3 = vals[Math.min(n - 1, s + 2)]; for (let t = 0; t < sub2; t++) { const u = t / sub2, u2 = u * u, u3 = u2 * u; out.push(0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3)); } } out.push(vals[n - 1]); return out; };
  const ch = [0, 1, 2, 3, 4].map((c) => spline(st.map((q) => q[c])));
  const p = [], i = [], rings = ch[0].length;
  for (let r = 0; r < rings; r++) {
    const x = ch[0][r], w = Math.max(0, ch[1][r]) / 2, h = Math.max(0, ch[2][r]) / 2, cy = ch[3][r], e = 2 / (2 + clamp(ch[4][r], 0, 1) * 8);
    for (let j = 0; j < seg; j++) { const t = (j / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); p.push(x, cy + h * Math.sign(s) * Math.pow(Math.abs(s), e), w * Math.sign(c) * Math.pow(Math.abs(c), e)); }
  }
  for (let r = 0; r < rings - 1; r++) for (let j = 0; j < seg; j++) { const a = r * seg + j, b = r * seg + ((j + 1) % seg), c2 = a + seg, d = b + seg; i.push(a, c2, b, b, c2, d); }
  for (const [r, fl] of [[0, true], [rings - 1, false]]) { const ci = p.length / 3; p.push(ch[0][r], ch[3][r], 0); for (let j = 0; j < seg; j++) { const a = r * seg + j, b = r * seg + ((j + 1) % seg); if (fl) i.push(ci, a, b); else i.push(ci, b, a); } }
  return outward(weld(M(p, i), 1e-10));
}
/** OBJ text: "v x y z" and "f a b c [d ...]" (1-based, a/b/c forms and negative indices allowed). */
export function parseOBJ(text) {
  const p = [], i = [];
  String(text || "").split(/\r?\n/).slice(0, 200000).forEach((line) => {
    const t = line.trim().split(/\s+/);
    if (t[0] === "v" && t.length >= 4) p.push(+t[1] || 0, +t[2] || 0, +t[3] || 0);
    else if (t[0] === "f" && t.length >= 4) {
      const n = p.length / 3, idx = t.slice(1).map((v) => { const k = parseInt(v.split("/")[0], 10); return k < 0 ? n + k : k - 1; }).filter((k) => k >= 0 && k < n);
      for (let k = 1; k + 1 < idx.length; k++) i.push(idx[0], idx[k], idx[k + 1]);
    }
  });
  return M(p, i);
}
function screwMesh(radius, length, pitch, head) {
  const height = radius * 0.65, bottom = -(length + height) / 2, shoulder = bottom + length;
  const count = 60, levels = Math.ceil((length / pitch) * 16), p = [], i = [];
  const ring = (y, radiusAt) => {
    const base = p.length / 3;
    for (let k = 0; k < count; k++) { const th = (k / count) * Math.PI * 2, r = radiusAt(th); p.push(r * Math.cos(th), y, r * Math.sin(th)); }
    if (base) for (let k = 0; k < count; k++) { const j = (k + 1) % count, a = base - count + k, b = base - count + j; i.push(a, base + k, b, b, base + k, base + j); }
    return base;
  };
  for (let k = 0; k <= levels; k++) {
    const y = (k / levels) * length, fade = Math.min(1, (y / pitch) * 3, ((length - y) / pitch) * 2);
    ring(bottom + y, (th) => { const ph = th / (2 * Math.PI) - y / pitch; const tooth = clamp(2.1 - 5 * Math.abs(ph - Math.round(ph)), 0, 1); return radius * (0.83 + 0.17 * tooth * fade); });
  }
  const hex = (th) => (head * Math.cos(Math.PI / 6)) / Math.cos((th % (Math.PI / 3)) - Math.PI / 6);
  ring(shoulder, hex);
  const top = ring(shoulder + height, hex);
  for (const [start, y, upper] of [[0, bottom, false], [top, shoulder + height, true]]) {
    const c = p.length / 3; p.push(0, y, 0);
    for (let k = 0; k < count; k++) { const a = start + k, b = start + ((k + 1) % count); i.push(c, upper ? b : a, upper ? a : b); }
  }
  return outward(M(p, i));
}
function gearShape(r, N, bore, boreSegs) {
  const m = (2 * r) / N, ra = r + m, rr = Math.max(r * 0.3, r - 1.25 * m), outer = [];
  for (let k = 0; k < N; k++) {
    const a0 = (k / N) * Math.PI * 2, step = (Math.PI * 2) / N;
    for (const [rad, a] of [[rr, a0], [rr, a0 + step * 0.1], [ra, a0 + step * 0.28], [ra, a0 + step * 0.47], [rr, a0 + step * 0.65]]) outer.push([Math.cos(a) * rad, Math.sin(a) * rad]);
  }
  const holes = bore > 0 ? [Array.from({ length: boreSegs }, (_, k) => { const a = -(k / boreSegs) * Math.PI * 2; return [Math.cos(a) * bore, Math.sin(a) * bore]; })] : [];
  return { shape: { outer, holes }, m };
}
function arrowMesh(L, r, o) {
  const headLen = Math.min(L * 0.32, Math.max(r * 7, L * 0.18)), shaftLen = Math.max(0.001, L - headLen);
  const at = (m, y) => transformMesh(m, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, y, 0]);
  const parts = [
    at(sphereMeshT(r * 1.15, { segments: segOf(o, 14, 1) }), r * 0.6),
    at(cylinderMeshT(r, r, shaftLen, 0, { segments: segOf(o, 16, 1) }), shaftLen / 2),
    at(cylinderMeshT(r * 2.7, r * 2.7, r * 0.6, 0, { segments: segOf(o, 20, 1) }), shaftLen + r * 0.3),
    at(revolve([[0, -headLen / 2], [r * 2.7, -headLen / 2], [0, headLen / 2]], segOf(o, 22, 1)), shaftLen + headLen / 2),
  ];
  return unionAll(parts) || mergeMeshes(parts);
}
function displaceMesh(m, noise) {
  const amp = clamp(noise.amp === undefined ? 0.1 : noise.amp, 0, 3), freq = clamp(noise.freq === undefined ? 1.5 : noise.freq, 0.05, 12), seed = noise.seed | 0, p = m.p.slice();
  for (let k = 0; k < p.length; k += 3) {
    const x = p[k], y = p[k + 1], z = p[k + 2];
    let d = fbm(x * freq, y * freq, z * freq, seed, 3);
    if (noise.ridge) d = (1 - Math.abs(d)) * 2 - 1;
    d *= amp;
    let dir = [x, y, z]; const l = len(dir); dir = l < 1e-4 ? [0, 1, 0] : mul(dir, 1 / l);
    p[k] = x + dir[0] * d; p[k + 1] = y + dir[1] * d; p[k + 2] = z + dir[2] * d;
  }
  return { ...m, p };
}

/**
 * The closed mesh of one part, in its own frame. `o.segments` fixes the radial resolution (else the viewer's level-of-detail
 * rule scaled by `o.quality`). Returns null for a part that has no solid (a particle stream). Model-written generator code
 * ("proc") is never run headless: pass the host's own mesher instead.
 */
export function partSolid(ps, o = {}) {
  const a = Array.isArray(ps.size) ? ps.size : [];
  const n = (k, d) => clamp(a[k] === undefined || a[k] === null || !Number.isFinite(+a[k]) ? d : +a[k], 0.001, 80);
  if (ps.noise && ["sphere", "cylinder", "capsule", "cone", "torus"].includes(ps.type)) return outward(displaceMesh(weld(partSolid({ ...ps, noise: null }, o), 1e-10), ps.noise));
  switch (ps.type) {
    case "box": {
      const w = n(0, 1), h = n(1, 1), d = n(2, 1), k = ps.bevel === undefined ? 0.14 : clamp(num(ps.bevel, 0), 0, 1);
      const r = Math.min(Math.min(w, h, d) * 0.5 * k * 1.6, 0.18);
      return r > 0.004 ? roundedBoxMesh(w, h, d, r, { segments: o.segments ? Math.max(16, o.segments * 0.75) : 24 * (o.quality || 1) }) : boxMeshT(w, h, d);
    }
    case "sphere": { const r = n(0, 1); return sphereMeshT(r, { segments: segOf(o, 40, r) }); }
    case "cylinder": { const r = Math.max(n(0, 0.5), n(1, 0.5)); return cylinderMeshT(n(0, 0.5), n(1, 0.5), n(2, 1), 0, { segments: segOf(o, 40, r) }); }
    case "cone": { const r = n(0, 0.5), h = n(1, 1); return revolve([[0, -h / 2], [r, -h / 2], [0, h / 2]], segOf(o, 40, r)); }
    case "torus": { const R = n(0, 1), r = Math.min(n(1, 0.2), R * 0.999); return transformMesh(torusMeshT(R, r, { segments: segOf(o, 72, R) }), rotMat([90, 0, 0])); }
    case "capsule": { const r = n(0, 0.3); return capsuleMeshT(r, n(1, 1), { segments: segOf(o, 20, r) }); }
    case "pipe": {
      const outer = n(0, 0.5), inner = Math.min(outer * 0.99, n(1, 0.375)), h = n(2, 1) / 2;
      return revolve([[inner, -h], [outer, -h], [outer, h], [inner, h]], segOf(o, 80, outer), true);
    }
    case "plane": { const w = n(0, 1) / 2, h = n(1, 1) / 2; return sheet(M([-w, -h, 0, w, -h, 0, w, h, 0, -w, h, 0], [0, 1, 2, 0, 2, 3])); }
    case "ring": {
      const r0 = n(0, 0.5), r1 = n(1, 1), s = segOf(o, 72, r1), p = [], i = [];
      for (let k = 0; k < s; k++) { const t = (k / s) * Math.PI * 2; p.push(r0 * Math.cos(t), r0 * Math.sin(t), 0, r1 * Math.cos(t), r1 * Math.sin(t), 0); }
      for (let k = 0; k < s; k++) { const a = 2 * k, b = 2 * k + 1, c = 2 * ((k + 1) % s) + 1, d = 2 * ((k + 1) % s); i.push(a, b, c, a, c, d); }
      return sheet(M(p, i));
    }
    case "lathe": {
      // The profile exactly as the viewer revolves it (THREE.LatheGeometry): from the axis back to the axis it is a solid, a closed loop is
      // a closed ring, and any other profile is an open wall (a duct, a cup, a hood), never filled in.
      const pts = (ps.points || [[0, 0], [1, 0], [1, 1], [0, 1]]).slice(0, 40).map((q) => [clamp(num(q[0], 0), 0, 60), clamp(num(q[1], 0), -60, 60)]);
      if (pts.length < 2) return null;
      const first = pts[0], last = pts[pts.length - 1], seg = segOf(o, 56, 1);
      if (pts.length > 3 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-9) return weld(revolve(pts.slice(0, -1), seg, true), 1e-10);
      if (first[0] <= 1e-9 && last[0] <= 1e-9) return weld(revolve(pts, seg), 1e-10);
      return sheet(weld(revolve(pts, seg), 1e-10));
    }
    case "extrude": {
      const depth = clamp(ps.depth === undefined ? 0.5 : num(ps.depth, 0.5), 0.01, 40);
      let shapes = [];
      if (typeof ps.svg === "string" && ps.svg) {
        try { shapes = ringsToShapes(parseSvgPath(ps.svg, 24).map((r) => r.map(([x, y]) => [x, -y]))); } catch (_) { shapes = []; }
      }
      if (!shapes.length) {
        const pts = (ps.points || [[0, 0], [1, 0], [1, 1], [0, 1]]).slice(0, 120).map((q) => [clamp(num(q[0], 0), -60, 60), clamp(num(q[1], 0), -60, 60)]);
        shapes = [{ outer: pts, holes: (ps.holes || []).slice(0, 24).map((h) => h.map((q) => [num(q[0], 0), num(q[1], 0)])) }];
      }
      const bev = ps.bevel ? clamp(num(ps.bevel, 0), 0, Math.min(0.5, depth * 0.45)) : 0;
      return extrudeShapes(shapes, depth, bev, 3);
    }
    case "gear": {
      const r = n(0, 0.5), thick = n(1, 0.12), N = Math.round(clamp(a[2] || 16, 6, 120)), bore = clamp(a[3] || 0, 0, r * 0.7);
      const { shape, m } = gearShape(r, N, bore, segOf(o, 32, bore));
      return extrudeShapes([shape], thick, Math.min(m * 0.12, thick * 0.2), 2);
    }
    case "loft": return ps.sections ? weld(sectionLoft(ps.sections, ps), 1e-9) : loftMesh(ps.stations, { seg: o.segments || 40, smooth: 6 });
    case "tube": {
      const pts = ps.points && ps.points.length > 1 ? ps.points : [[0, 0, 0], [1, 0, 0]];
      const count = Math.min(pts.length, 40), segs = clamp(count * 14, 24, 480), closed = !!ps.closed;
      const { P, T } = frenetPath(pts.slice(0, 40), closed, "catmullrom", 0.5, segs);
      const { N, B } = transportFrames(T, closed);
      return sweepCircle(P, N, B, n(0, 0.05), o.segments ? Math.max(6, Math.round(o.segments / 3)) : 10, closed);
    }
    case "spring": {
      const R = n(0, 0.5), wire = n(1, 0.03), H = n(2, 1), turns = n(3, 6), segs = Math.ceil(turns * 24);
      const P = [], T = [];
      for (let k = 0; k <= segs; k++) {
        const u = k / segs, ang = u * turns * 2 * Math.PI;
        P.push([R * Math.cos(ang), H * (u - 0.5), R * Math.sin(ang)]);
        T.push(norm([-R * Math.sin(ang) * turns * 2 * Math.PI, H, R * Math.cos(ang) * turns * 2 * Math.PI]));
      }
      const { N, B } = transportFrames(T, false);
      return sweepCircle(P, N, B, wire, 12, false);
    }
    case "screw": { const radius = n(0, 0.16), length = n(1, 1.2); return screwMesh(radius, length, n(2, radius * 1.25), n(3, radius * 1.8)); }
    case "arrow": {
      const d = Array.isArray(ps.dir) ? [num(ps.dir[0], 0), num(ps.dir[1], 1), num(ps.dir[2], 0)] : [0, 1, 0];
      const L = clamp(len(d), 0.05, 40);
      const m = arrowMesh(L, n(0, 0.04), o);
      return len(d) > 1e-9 ? turnAxis(m, [0, 1, 0], d) : m;
    }
    case "ribbon": {
      const pts = ps.points && ps.points.length > 1 ? ps.points : [[-1, 0, 0], [1, 0, 0]];
      const F = pathFrames(pts, ps.up, clamp(pts.length * 10, 40, 400));
      const w = n(0, 2) / 2, th = n(1, 0.12), p = [], i = [];
      for (let k = 0; k <= F.samples; k++) {
        const S = norm(cross(F.T[k], F.U[k])), P = F.P[k], U = F.U[k];
        for (const q of [add(P, mul(S, w)), sub(P, mul(S, w)), sub(sub(P, mul(S, w)), mul(U, th)), sub(add(P, mul(S, w)), mul(U, th))]) p.push(...q);
      }
      for (let k = 0; k < F.samples; k++) for (let e = 0; e < 4; e++) { const a = 4 * k + e, b = 4 * k + ((e + 1) % 4), c = a + 4, d = b + 4; i.push(a, c, b, b, c, d); }
      const last = 4 * F.samples; i.push(0, 1, 2, 0, 2, 3, last, last + 2, last + 1, last, last + 3, last + 2);
      return outward(weld(M(p, i), 1e-10));
    }
    case "polymesh": {
      const vs = (ps.vertices || []).slice(0, 12000), idx = [];
      (ps.faces || []).slice(0, 24000).forEach((f) => { if (!Array.isArray(f)) return; if (f.length === 3) idx.push(f[0], f[1], f[2]); else if (f.length === 4) idx.push(f[0], f[1], f[2], f[0], f[2], f[3]); });
      const p = vs.flatMap((v) => [clamp(num(v[0], 0), -200, 200), clamp(num(v[1], 0), -200, 200), clamp(num(v[2], 0), -200, 200)]);
      const i = []; for (let t = 0; t + 2 < idx.length; t += 3) if ([idx[t], idx[t + 1], idx[t + 2]].every((k) => Number.isInteger(k) && k >= 0 && k < vs.length)) i.push(idx[t], idx[t + 1], idx[t + 2]);
      return M(p, i);
    }
    case "obj": return parseOBJ(ps.obj);
    case "mesh": {
      const b = ps.base || {}, mm = buildMesh({ prim: b.type === "cylinder" ? "cylinder" : "box", size: b.size }, ps.edit), i = [];
      for (const f of mm.faces) for (let k = 2; k < f.v.length; k++) i.push(f.v[0], f.v[k - 1], f.v[k]);
      return M(mm.verts.flat(), i);
    }
    case "sdf": {
      if (!ps.sdf) return null;
      // exact first: a through-cut profile, then exact polyhedral booleans; Surface Nets only for blends and warps
      const res = Math.round((ps.res || 48) * (o.quality || 1));
      const prof = profileCut(ps.sdf, o.segments || res);
      if (prof) return M(Array.from(prof.positions), Array.from(prof.indices));
      const ex = exactSdf(ps.sdf, { quality: o.quality || 1, segments: o.segments });
      if (ex && ex.closed !== false) return { p: ex.p, i: ex.i, exact: true };
      const m = meshSdf(compileSdf(ps.sdf), { res, smooth: ps.smooth === undefined ? 1 : ps.smooth, extent: ps.extent || 3, domain: sdfAabb(ps.sdf) });
      return { p: Array.from(m.positions), i: Array.from(m.indices), approx: true };
    }
    case "stream": return null;
    case "proc": throw new Error("generator parts (proc) run only in the viewer sandbox; pass a surface callback to mesh them headless");
    default: return null;
  }
}
