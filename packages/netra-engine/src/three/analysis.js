/**
 * Mesh analysis from first principles: topology (V, E, F, Euler characteristic, shells, genus), mass properties (volume,
 * area, centroid, inertia), plane sections (closed loops with area and perimeter), exact triangle-triangle clearance on a
 * bounding-volume tree, inside tests by winding number, a contact graph for assemblies, and feature finding (flat faces,
 * symmetry planes, wall thickness). A mesh is { p: [x, y, z, ...], i: [a, b, c, ...] }.
 */
import { csg, boxMeshT, transformMesh, meshVolume } from "./csg.js";

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const vtx = (m, k) => [m.p[3 * k], m.p[3 * k + 1], m.p[3 * k + 2]];
const round = (v, d = 6) => (Number.isFinite(v) ? +v.toFixed(d) : v);

/** Weld exactly-equal positions so topology is about the surface, not about how the vertices were listed. */
function canonical(m) {
  const key = new Map(), remap = new Int32Array(m.p.length / 3), p = [];
  for (let k = 0; k < m.p.length / 3; k++) { const s = m.p[3 * k] + "," + m.p[3 * k + 1] + "," + m.p[3 * k + 2]; let id = key.get(s); if (id === undefined) { id = p.length / 3; key.set(s, id); p.push(m.p[3 * k], m.p[3 * k + 1], m.p[3 * k + 2]); } remap[k] = id; }
  const i = []; for (let t = 0; t < m.i.length; t += 3) i.push(remap[m.i[t]], remap[m.i[t + 1]], remap[m.i[t + 2]]);
  return { p, i };
}

/** Topology: counts, open/non-manifold/inconsistent edges, connected shells, Euler characteristic and genus of each shell. */
export function topologyOf(input) {
  const m = canonical(input), nT = m.i.length / 3, nV = m.p.length / 3;
  const edges = new Map(), parent = new Int32Array(nT).map((_, k) => k);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  let degenerate = 0;
  for (let t = 0; t < nT; t++) {
    const a = m.i[3 * t], b = m.i[3 * t + 1], c = m.i[3 * t + 2];
    if (a === b || b === c || a === c || len(cross(sub(vtx(m, b), vtx(m, a)), sub(vtx(m, c), vtx(m, a)))) < 1e-18) degenerate++;
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u < v ? u * nV + v : v * nV + u;
      const e = edges.get(k) || { n: 0, bal: 0, tris: [] };
      e.n++; e.bal += u < v ? 1 : -1; e.tris.push(t); edges.set(k, e);
    }
  }
  let open = 0, nonManifold = 0, inconsistent = 0;
  for (const e of edges.values()) {
    if (e.n === 1) open++; else if (e.n > 2) nonManifold++; else if (e.bal !== 0) inconsistent++;
    for (let k = 1; k < e.tris.length; k++) { const x = find(e.tris[0]), y = find(e.tris[k]); if (x !== y) parent[x] = y; }
  }
  const shells = new Map();
  for (let t = 0; t < nT; t++) { const r = find(t); const s = shells.get(r) || { F: 0, verts: new Set(), edges: new Set() }; s.F++; for (let k = 0; k < 3; k++) s.verts.add(m.i[3 * t + k]); shells.set(r, s); }
  for (const [k, e] of edges) shells.get(find(e.tris[0])).edges.add(k);
  const shellList = [...shells.values()].map((s) => { const chi = s.verts.size - s.edges.size + s.F; return { V: s.verts.size, E: s.edges.size, F: s.F, chi, genus: (2 - chi) / 2 }; });
  const used = new Set(m.i);
  const V = used.size, E = edges.size, F = nT, chi = V - E + F;
  const closed = F > 0 && !open && !nonManifold && !inconsistent;
  return { V, E, F, chi, shells: shellList.length, genus: closed ? shellList.reduce((g, s) => g + s.genus, 0) : null, open, nonManifold, inconsistent, degenerate, closed, shellList };
}

/** Volume, area, centroid and inertia tensor (unit density, about the centroid) by exact tetrahedral integration. */
export function massProperties(m, density = 1) {
  let V = 0, A = 0, cx = 0, cy = 0, cz = 0;
  let xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, zx = 0;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < m.p.length; k += 3) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], m.p[k + d]); hi[d] = Math.max(hi[d], m.p[k + d]); }
  for (let t = 0; t < m.i.length; t += 3) {
    const a = vtx(m, m.i[t]), b = vtx(m, m.i[t + 1]), c = vtx(m, m.i[t + 2]);
    const n = cross(sub(b, a), sub(c, a));
    A += len(n) / 2;
    const v = dot(a, cross(b, c)) / 6;
    V += v;
    cx += (v * (a[0] + b[0] + c[0])) / 4; cy += (v * (a[1] + b[1] + c[1])) / 4; cz += (v * (a[2] + b[2] + c[2])) / 4;
    // second moments of the tetrahedron (0, a, b, c): integral of x_i x_j = v/20 (sum_k a_i a_j terms + (sum a_i)(sum a_j))
    const s = (i, j) => (v / 20) * (a[i] * a[j] + b[i] * b[j] + c[i] * c[j] + (a[i] + b[i] + c[i]) * (a[j] + b[j] + c[j]));
    xx += s(0, 0); yy += s(1, 1); zz += s(2, 2); xy += s(0, 1); yz += s(1, 2); zx += s(2, 0);
  }
  const c = Math.abs(V) > 1e-15 ? [cx / V, cy / V, cz / V] : [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  // shift the second moments to the centroid (parallel axis), then I = trace(S) * 1 - S
  const Sxx = xx - V * c[0] * c[0], Syy = yy - V * c[1] * c[1], Szz = zz - V * c[2] * c[2], Sxy = xy - V * c[0] * c[1], Syz = yz - V * c[1] * c[2], Szx = zx - V * c[2] * c[0];
  const I = [[Syy + Szz, -Sxy, -Szx], [-Sxy, Sxx + Szz, -Syz], [-Szx, -Syz, Sxx + Syy]].map((r) => r.map((x) => x * density));
  return { volume: V, area: A, mass: V * density, centroid: c, inertia: I, bounds: [lo, hi], size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
}

/** Principal moments and axes of a symmetric 3x3 tensor (Jacobi rotations). */
export function principalAxes(I) {
  const a = I.map((r) => r.slice()), v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 32; sweep++) {
    let off = 0; for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) off += a[p][q] * a[p][q];
    if (off < 1e-30) break;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-300) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
    }
  }
  const out = [0, 1, 2].map((k) => ({ moment: a[k][k], axis: [v[0][k], v[1][k], v[2][k]] }));
  return out.sort((x, y) => x.moment - y.moment);
}

/** Cut a closed mesh with the plane n.x = d: closed loops (CCW seen from +n around material), their areas and perimeters. */
export function section(m, plane = {}) {
  let n = Array.isArray(plane.n) ? plane.n : plane.axis === "x" ? [1, 0, 0] : plane.axis === "z" ? [0, 0, 1] : [0, 1, 0];
  const nl = len(n) || 1; n = mul(n, 1 / nl);
  const d = (typeof plane.d === "number" ? plane.d : typeof plane.at === "number" ? plane.at : 0) / (Array.isArray(plane.n) ? nl : 1);
  // an in-plane basis (u, w) with u x w = n
  const u0 = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], u = (() => { const c = cross(n, u0); const l = len(c); return mul(c, 1 / l); })(), w = cross(n, u);
  const scale = Math.max(1e-9, ...[0, 1, 2].map((k) => { let lo = Infinity, hi = -Infinity; for (let j = k; j < m.p.length; j += 3) { lo = Math.min(lo, m.p[j]); hi = Math.max(hi, m.p[j]); } return hi - lo; }));
  const eps = 1e-9 * scale, segs = [];
  const sd = (q) => { const s = dot(n, q) - d; return Math.abs(s) < eps ? (s >= 0 ? eps : -eps) : s; }; // nudge vertices off the plane: symbolic perturbation
  for (let t = 0; t < m.i.length; t += 3) {
    const P = [vtx(m, m.i[t]), vtx(m, m.i[t + 1]), vtx(m, m.i[t + 2])], S = P.map(sd);
    const pts = [];
    for (let k = 0; k < 3; k++) { const a = P[k], b = P[(k + 1) % 3], sa = S[k], sb = S[(k + 1) % 3]; if ((sa > 0) !== (sb > 0)) { const f = sa / (sa - sb); pts.push(add(a, mul(sub(b, a), f))); } }
    if (pts.length !== 2) continue;
    const tn = cross(sub(P[1], P[0]), sub(P[2], P[0]));
    let [a, b] = pts; const dir = cross(n, tn);
    if (dot(sub(b, a), dir) < 0) [a, b] = [b, a];
    segs.push([[dot(a, u), dot(a, w)], [dot(b, u), dot(b, w)]]);
  }
  // chain segments end to start through a hash of quantised points
  const q = (p) => Math.round(p[0] / (eps * 100)) + ":" + Math.round(p[1] / (eps * 100));
  const from = new Map(); segs.forEach((s, k) => { const key = q(s[0]); (from.get(key) || from.set(key, []).get(key)).push(k); });
  const used = new Uint8Array(segs.length), loops = [];
  for (let k = 0; k < segs.length; k++) {
    if (used[k]) continue;
    const loop = [segs[k][0]]; let cur = k, guard = 0;
    while (guard++ < segs.length + 2) {
      used[cur] = 1; const end = segs[cur][1]; loop.push(end);
      const next = (from.get(q(end)) || []).find((j) => !used[j]);
      if (next === undefined) break;
      cur = next;
    }
    const closed = q(loop[0]) === q(loop[loop.length - 1]);
    if (closed) loop.pop();
    if (loop.length >= 3) loops.push({ points: loop, closed });
  }
  const out = loops.map((L) => {
    let a = 0, per = 0;
    for (let j = 0; j < L.points.length; j++) { const p = L.points[j], r = L.points[(j + 1) % L.points.length]; a += (p[0] * r[1] - r[0] * p[1]) / 2; if (j < L.points.length - 1 || L.closed) per += Math.hypot(r[0] - p[0], r[1] - p[1]); }
    return { area: a, perimeter: per, closed: L.closed, hole: a < 0, points3: L.points.map(([x, y]) => add(add(mul(n, d), mul(u, x)), mul(w, y))), points: L.points };
  });
  return { plane: { n, d }, basis: { u, w }, loops: out, area: out.reduce((s, L) => s + L.area, 0), perimeter: out.reduce((s, L) => s + L.perimeter, 0), holes: out.filter((L) => L.hole).length, islands: out.filter((L) => !L.hole).length };
}

// ------------------------------------------------------------------ bounding-volume tree and exact distances
/** An AABB tree over a mesh's triangles (median split on the longest axis). */
export function buildBVH(m) {
  const nT = m.i.length / 3, boxes = new Float64Array(nT * 6), cent = new Float64Array(nT * 3), idx = Array.from({ length: nT }, (_, k) => k);
  for (let t = 0; t < nT; t++) {
    for (let d = 0; d < 3; d++) {
      const a = m.p[3 * m.i[3 * t] + d], b = m.p[3 * m.i[3 * t + 1] + d], c = m.p[3 * m.i[3 * t + 2] + d];
      boxes[6 * t + d] = Math.min(a, b, c); boxes[6 * t + 3 + d] = Math.max(a, b, c); cent[3 * t + d] = (a + b + c) / 3;
    }
  }
  const make = (list) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const t of list) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], boxes[6 * t + d]); hi[d] = Math.max(hi[d], boxes[6 * t + 3 + d]); }
    if (list.length <= 8) return { lo, hi, tris: list };
    const ext = [0, 1, 2].map((d) => hi[d] - lo[d]), ax = ext[0] >= ext[1] && ext[0] >= ext[2] ? 0 : ext[1] >= ext[2] ? 1 : 2;
    list.sort((x, y) => cent[3 * x + ax] - cent[3 * y + ax]);
    const mid = list.length >> 1;
    return { lo, hi, left: make(list.slice(0, mid)), right: make(list.slice(mid)) };
  };
  return { m, root: nT ? make(idx) : null };
}
const boxDist = (a, b) => { let s = 0; for (let d = 0; d < 3; d++) { const g = Math.max(0, a.lo[d] - b.hi[d], b.lo[d] - a.hi[d]); s += g * g; } return Math.sqrt(s); };
/** Closest point on triangle abc to p (Ericson, Real-Time Collision Detection 5.1.5). */
export function closestOnTriangle(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, mul(ab, d1 / (d1 - d3)));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, mul(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, mul(sub(c, b), (d4 - d3) / (d4 - d3 + (d5 - d6))));
  const den = 1 / (va + vb + vc);
  return add(a, add(mul(ab, vb * den), mul(ac, vc * den)));
}
/** Closest points between segments p1q1 and p2q2 (Ericson 5.1.9). */
function segSeg(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= 1e-30 && e <= 1e-30) return [p1, p2];
  if (a <= 1e-30) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = dot(d1, r);
    if (e <= 1e-30) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > 1e-30 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  return [add(p1, mul(d1, s)), add(p2, mul(d2, t))];
}
/**
 * Segment pq against triangle abc: 2 = passes strictly through its interior (a real crossing), 1 = touches it (an end on the
 * face, along an edge, or lying in the face), 0 = misses. `eps` is a length.
 */
function segTri(p, q, a, b, c, eps) {
  const n = cross(sub(b, a), sub(c, a)), nl = len(n);
  if (nl < 1e-300) return 0;
  const dp = dot(sub(p, a), n) / nl, dq = dot(sub(q, a), n) / nl;
  if ((dp > eps && dq > eps) || (dp < -eps && dq < -eps)) return 0;
  const onFace = (x) => len(sub(closestOnTriangle(x, a, b, c), x)) <= eps;
  if (Math.abs(dp) <= eps && Math.abs(dq) <= eps) return onFace(p) || onFace(q) || onFace(mul(add(p, q), 0.5)) || segSegTouch(p, q, a, b, c, eps) ? 1 : 0;
  if (Math.abs(dp) <= eps) return onFace(p) ? 1 : 0;
  if (Math.abs(dq) <= eps) return onFace(q) ? 1 : 0;
  const x = add(p, mul(sub(q, p), dp / (dp - dq)));
  // barycentric position of x, measured as distances to the three edge lines inside the plane
  const inside = [[a, b], [b, c], [c, a]].map(([u, v]) => dot(cross(sub(v, u), sub(x, u)), n) / (nl * (len(sub(v, u)) || 1)));
  if (inside.every((d) => d > eps)) return 2;
  return inside.every((d) => d >= -eps) ? 1 : 0;
}
const segSegTouch = (p, q, a, b, c, eps) => [[a, b], [b, c], [c, a]].some(([u, v]) => { const [x, y] = segSeg(p, q, u, v); return len(sub(x, y)) <= eps; });
/** Exact distance between two triangles (0 when they meet), with the closest points and whether they truly cross. */
export function triTri(A, B, eps = 1e-12) {
  let touch = null;
  for (let k = 0; k < 3; k++) {
    for (const [P, Q, T] of [[A[k], A[(k + 1) % 3], B], [B[k], B[(k + 1) % 3], A]]) {
      const r = segTri(P, Q, T[0], T[1], T[2], eps);
      if (r === 2) return { d: 0, a: P, b: P, crossing: true };
      if (r === 1 && !touch) touch = { d: 0, a: P, b: P, crossing: false };
    }
  }
  if (touch) return touch;
  let best = { d: Infinity, a: null, b: null, crossing: false };
  const take = (x, y) => { const d = len(sub(x, y)); if (d < best.d) best = { d, a: x, b: y, crossing: false }; };
  for (let k = 0; k < 3; k++) { take(A[k], closestOnTriangle(A[k], B[0], B[1], B[2])); const q = closestOnTriangle(B[k], A[0], A[1], A[2]); take(q, B[k]); }
  for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) { const [x, y] = segSeg(A[j], A[(j + 1) % 3], B[k], B[(k + 1) % 3]); take(x, y); }
  return best;
}
const triOf = (m, t) => [vtx(m, m.i[3 * t]), vtx(m, m.i[3 * t + 1]), vtx(m, m.i[3 * t + 2])];
/** Minimum distance between two meshes' surfaces (0 if they touch or cross), the closest points, and whether surfaces cross. */
export function clearance(ma, mb, opts = {}) {
  const A = ma.root ? ma : buildBVH(ma), B = mb.root ? mb : buildBVH(mb);
  // maxDistance prunes everything farther away: "is anything within d?" costs a fraction of the full minimum.
  // Touching (distance 0) keeps looking for a real crossing among the pairs that still touch; a crossing ends the search.
  let best = { distance: opts.maxDistance ?? Infinity, a: null, b: null };
  if (!A.root || !B.root) return { ...best, distance: Infinity };
  const st = [[A.root, B.root]], eps = opts.eps ?? 1e-9 * Math.max(1, ...A.root.hi.map((v, d) => Math.abs(v) + Math.abs(A.root.lo[d])), ...B.root.hi.map((v, d) => Math.abs(v) + Math.abs(B.root.lo[d])));
  const pruned = (d) => d > best.distance || (best.distance > 0 && d >= best.distance);
  let pairs = 0;
  const tb = (M, t) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) { const v = M.p[3 * M.i[3 * t + k] + d]; lo[d] = Math.min(lo[d], v); hi[d] = Math.max(hi[d], v); } return { lo, hi }; };
  while (st.length) {
    const [x, y] = st.pop();
    if (pruned(boxDist(x, y))) continue;
    if (x.tris && y.tris) {
      const bx = x.tris.map((s) => tb(A.m, s)), by = y.tris.map((t) => tb(B.m, t));
      for (let js = 0; js < x.tris.length; js++) for (let jt = 0; jt < y.tris.length; jt++) {
        if (pruned(Math.max(0, boxDist(bx[js], by[jt]) - eps))) continue;
        const s = x.tris[js], t = y.tris[jt];
        pairs++;
        const r = triTri(triOf(A.m, s), triOf(B.m, t), eps);
        if (r.crossing) return { distance: 0, a: r.a, b: r.b, crossing: true, pairs };
        if (r.d < best.distance || (r.d === 0 && !best.a)) best = { distance: r.d, a: r.a, b: r.b };
        if (best.distance === 0 && opts.crossing === false) return { ...best, crossing: false, pairs };
      }
      continue;
    }
    const splitX = !x.tris && (y.tris || (x.hi[0] - x.lo[0]) + (x.hi[1] - x.lo[1]) + (x.hi[2] - x.lo[2]) >= (y.hi[0] - y.lo[0]) + (y.hi[1] - y.lo[1]) + (y.hi[2] - y.lo[2]));
    const kids = splitX ? [[x.left, y], [x.right, y]] : [[x, y.left], [x, y.right]];
    kids.sort((u, v) => boxDist(v[0], v[1]) - boxDist(u[0], u[1]));
    for (const k of kids) st.push(k);
  }
  if (!best.a) return { distance: Infinity, a: null, b: null, crossing: false, pairs };
  return { ...best, crossing: false, touching: best.distance === 0, pairs };
}
/** Distance from a point to a mesh surface, with the closest point (BVH descent). */
export function pointDistance(mb, p) {
  const B = mb.root ? mb : buildBVH(mb);
  let best = { distance: Infinity, at: null };
  if (!B.root) return best;
  const pd = (n) => { let s = 0; for (let d = 0; d < 3; d++) { const g = Math.max(0, n.lo[d] - p[d], p[d] - n.hi[d]); s += g * g; } return Math.sqrt(s); };
  const st = [B.root];
  while (st.length) {
    const n = st.pop();
    if (pd(n) >= best.distance) continue;
    if (n.tris) { for (const t of n.tris) { const [a, b, c] = triOf(B.m, t), q = closestOnTriangle(p, a, b, c), d = len(sub(q, p)); if (d < best.distance) best = { distance: d, at: q }; } continue; }
    const kids = [n.left, n.right].sort((u, v) => pd(v) - pd(u));
    st.push(kids[0], kids[1]);
  }
  return best;
}
/** Generalised winding number of a closed mesh at p: about 1 inside, 0 outside (robust to small cracks). */
export function windingNumber(m, p) {
  let sum = 0;
  for (let t = 0; t < m.i.length; t += 3) {
    const a = sub(vtx(m, m.i[t]), p), b = sub(vtx(m, m.i[t + 1]), p), c = sub(vtx(m, m.i[t + 2]), p);
    const la = len(a), lb = len(b), lc = len(c);
    const num = dot(a, cross(b, c)), den = la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb;
    sum += 2 * Math.atan2(num, den);
  }
  return sum / (4 * Math.PI);
}
export const isInside = (m, p) => windingNumber(m, p) > 0.5;

/**
 * Contact graph of an assembly: for each pair of parts, INTERSECTING (surfaces cross, or one sits inside the other),
 * CONTACT (closer than `touch`), NEAR (closer than `near`) or DISJOINT, with the gap and the closest points.
 */
export function contactGraph(parts, opts = {}) {
  const touch = opts.touch ?? 1e-3, near = opts.near ?? 0.05;
  const items = parts.map((q) => ({ id: q.id, m: q, bvh: buildBVH(q) })).filter((q) => q.bvh.root);
  const out = [];
  for (let x = 0; x < items.length; x++) for (let y = x + 1; y < items.length; y++) {
    const A = items[x], B = items[y];
    const lower = boxDist(A.bvh.root, B.bvh.root);
    if (lower > near) { out.push({ a: A.id, b: B.id, kind: "DISJOINT", gapAtLeast: round(lower) }); continue; }
    // one inside the other overlaps in volume whatever the surfaces do (and the winding number is cheaper than the distance)
    const inBox = (q, box) => q.every((v, d) => v >= box.lo[d] && v <= box.hi[d]);
    // a vertex well inside the other (winding > 3/4: a point on its surface reads 1/2 or less) means the volumes overlap
    const deep = (P, Q) => { const nV = P.m.p.length / 3; for (const k of [0, nV >> 1, nV - 1]) { const v = vtx(P.m, k); if (inBox(v, Q.bvh.root) && windingNumber(Q.m, v) > 0.75) return true; } return false; };
    if (deep(A, B) || deep(B, A)) { out.push({ a: A.id, b: B.id, kind: "INTERSECTING", gap: 0, contained: true }); continue; }
    const c = clearance(A.bvh, B.bvh, { maxDistance: near * (1 + 1e-9) });
    if (!c.a) { out.push({ a: A.id, b: B.id, kind: "DISJOINT", gapAtLeast: round(near) }); continue; }
    let kind = c.crossing ? "INTERSECTING" : c.distance <= touch ? "CONTACT" : "NEAR";
    // surfaces that meet without crossing transversally may still overlap in volume (coplanar faces, shared extents): measure it
    if (!c.crossing && c.distance === 0) { const v = overlapVolume(A, B); if (v > 1e-9 * Math.max(1e-9, near) ** 2) { out.push({ a: A.id, b: B.id, kind: "INTERSECTING", gap: 0, overlap: round(v) }); continue; } }
    out.push({ a: A.id, b: B.id, kind, gap: round(c.distance), at: c.a.map((v) => round(v)) });
  }
  return out;
}

/** Volume shared by two closed meshes: an exact boolean, run only inside the overlap of their boxes (a flat overlap is zero). */
export function overlapVolume(A, B) {
  const ra = A.bvh ? A.bvh.root : buildBVH(A).root, rb = B.bvh ? B.bvh.root : buildBVH(B).root, ma = A.m || A, mb = B.m || B;
  const lo = [0, 1, 2].map((d) => Math.max(ra.lo[d], rb.lo[d])), hi = [0, 1, 2].map((d) => Math.min(ra.hi[d], rb.hi[d]));
  const ext = hi.map((v, d) => v - lo[d]), size = Math.max(...ra.hi.map((v, d) => v - ra.lo[d]), ...rb.hi.map((v, d) => v - rb.lo[d]), 1e-9);
  if (ext.some((e) => e <= 1e-9 * size)) return 0;
  const pad = 1e-6 * size, clip = transformMesh(boxMeshT(ext[0] + 2 * pad, ext[1] + 2 * pad, ext[2] + 2 * pad), [1, 0, 0, 0, 1, 0, 0, 0, 1], lo.map((v, d) => v + ext[d] / 2));
  const a = csg("intersect", ma, clip), b = csg("intersect", mb, clip);
  if (!a || !b || !a.i.length || !b.i.length) return 0;
  const both = csg("intersect", a, b);
  return both && both.i.length ? Math.max(0, meshVolume(both)) : 0;
}
/** Flat faces: triangles grouped across edges whose normals agree within `angle` degrees and lie on one plane. */
export function planarRegions(m, angle = 1) {
  const nT = m.i.length / 3, N = [], W = [], A = [];
  for (let t = 0; t < nT; t++) { const [a, b, c] = triOf(m, t), n = cross(sub(b, a), sub(c, a)), l = len(n) || 1; N.push(mul(n, 1 / l)); W.push(dot(mul(n, 1 / l), a)); A.push(l / 2); }
  const cm = canonical(m), nV = cm.p.length / 3, adj = new Map();
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) { const u = cm.i[3 * t + k], v = cm.i[3 * t + ((k + 1) % 3)], key = u < v ? u * nV + v : v * nV + u; (adj.get(key) || adj.set(key, []).get(key)).push(t); }
  const nb = Array.from({ length: nT }, () => []);
  for (const ts of adj.values()) if (ts.length === 2) { nb[ts[0]].push(ts[1]); nb[ts[1]].push(ts[0]); }
  const cos = Math.cos((angle * Math.PI) / 180), seen = new Uint8Array(nT), regions = [];
  let size = 1; for (let k = 0; k < cm.p.length; k++) size = Math.max(size, Math.abs(cm.p[k]));
  for (let t = 0; t < nT; t++) {
    if (seen[t]) continue;
    const st = [t], tris = []; seen[t] = 1; let area = 0;
    while (st.length) { const s = st.pop(); tris.push(s); area += A[s]; for (const r of nb[s]) if (!seen[r] && dot(N[r], N[t]) >= cos && Math.abs(W[r] - W[t]) < 1e-6 * size) { seen[r] = 1; st.push(r); } }
    regions.push({ normal: N[t].map((v) => round(v)), offset: round(W[t]), area, triangles: tris.length });
  }
  return regions.sort((a, b) => b.area - a.area);
}
/** Mirror symmetry about the planes through the centroid normal to x, y and z: every mirrored surface point must land on the surface. */
export function symmetry(m, tol) {
  const mp = massProperties(m), c = mp.centroid, size = Math.max(...mp.size, 1e-9), t = tol ?? size * 1e-3, B = buildBVH(m);
  const planes = [{ name: "x", n: [1, 0, 0] }, { name: "y", n: [0, 1, 0] }, { name: "z", n: [0, 0, 1] }];
  const nV = m.p.length / 3, step = Math.max(1, Math.floor(nV / 600));
  return planes.map(({ name, n }) => {
    let ok = 0, total = 0, worst = 0;
    for (let k = 0; k < nV; k += step) { const p = vtx(m, k), s = dot(sub(p, c), n), d = pointDistance(B, sub(p, mul(n, 2 * s))).distance; total++; worst = Math.max(worst, d); if (d <= t) ok++; }
    return { plane: name, through: c.map((v) => round(v)), symmetric: ok === total, match: round(ok / Math.max(1, total), 4), worst: round(worst) };
  });
}
/**
 * Nearest hit of the ray o + t*dir (t > 1e-7, t < maxT) on a mesh's bounding-volume tree (buildBVH), by Moller-Trumbore on each candidate
 * triangle. Returns t, or Infinity when the ray leaves without touching the mesh.
 */
export function raycast(B, o, dir, maxT = Infinity) {
  if (!B.root) return Infinity;
  const m = B.m;
  let best = maxT; const st = [B.root];
  while (st.length) {
    const nd = st.pop();
    let tmin = 0, tmax = best;
    for (let d = 0; d < 3; d++) { const inv = 1 / (dir[d] || 1e-300); let t0 = (nd.lo[d] - o[d]) * inv, t1 = (nd.hi[d] - o[d]) * inv; if (t0 > t1) [t0, t1] = [t1, t0]; tmin = Math.max(tmin, t0); tmax = Math.min(tmax, t1); }
    if (tmin > tmax) continue;
    if (nd.tris) for (const t of nd.tris) { const [a, b, c] = triOf(m, t), e1 = sub(b, a), e2 = sub(c, a), h = cross(dir, e2), det = dot(e1, h); if (Math.abs(det) < 1e-20) continue; const f = 1 / det, s = sub(o, a), u = f * dot(s, h); if (u < 0 || u > 1) continue; const q = cross(s, e1), v = f * dot(dir, q); if (v < 0 || u + v > 1) continue; const tt = f * dot(e2, q); if (tt > 1e-7 && tt < best) best = tt; }
    else st.push(nd.left, nd.right);
  }
  return best < maxT ? best : Infinity;
}

/** Wall thickness: from sample points on the surface, the distance to the far wall along the inward normal. */
export function wallThickness(m, samples = 400) {
  const B = buildBVH(m), nT = m.i.length / 3, out = [];
  if (!B.root) return { min: null, median: null, samples: 0 };
  const step = Math.max(1, Math.floor(nT / samples));
  const rayHit = (o, dir) => raycast(B, o, dir);
  for (let t = 0; t < nT; t += step) {
    const [a, b, c] = triOf(m, t), n = cross(sub(b, a), sub(c, a)), l = len(n);
    if (l < 1e-18) continue;
    const o = mul(add(add(a, b), c), 1 / 3), dir = mul(n, -1 / l);
    const h = rayHit(add(o, mul(dir, 1e-7)), dir);
    if (Number.isFinite(h)) out.push(h);
  }
  out.sort((x, y) => x - y);
  return { min: out.length ? out[0] : null, median: out.length ? out[out.length >> 1] : null, samples: out.length };
}

/** One report an agent can read after every edit: topology, mass properties and principal axes, rounded for diffs. */
export function analyzeMesh(m, opts = {}) {
  const topo = topologyOf(m), mp = massProperties(m, opts.density || 1);
  const r3 = (v) => v.map((x) => round(x));
  const rep = {
    V: topo.V, E: topo.E, F: topo.F, chi: topo.chi, shells: topo.shells, genus: topo.genus, closed: topo.closed,
    defects: { open: topo.open, nonManifold: topo.nonManifold, inconsistent: topo.inconsistent, degenerate: topo.degenerate },
    volume: round(mp.volume), area: round(mp.area), centroid: r3(mp.centroid), bounds: [r3(mp.bounds[0]), r3(mp.bounds[1])], size: r3(mp.size),
  };
  if (opts.inertia) { rep.inertia = mp.inertia.map(r3); rep.principal = principalAxes(mp.inertia).map((q) => ({ moment: round(q.moment), axis: r3(q.axis) })); }
  return rep;
}
