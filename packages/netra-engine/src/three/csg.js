// Netra exact solid kernel: boolean modelling on polygon meshes (BSP trees), tessellation of the SDF primitives as true polyhedra,
// vertex welding, T-junction repair, coplanar dissolve and ear-clipping triangulation (with holes). Pure JavaScript (no Three.js):
// unit-testable in Node, inlined into the sandboxed 3D engine so CAD booleans come out crisp, and used by the headless exporters.
// Written from first principles; nothing here is ported from another modelling package.
//
// A mesh is { p: [x, y, z, ...], i: [a, b, c, ...] }: triangles wound counter-clockwise seen from outside (outward normals).
// `exactSdf(tree)` turns an SDF graph made only of hard booleans, rigid transforms, patterns and the primitives below into such a mesh,
// and returns null for anything that is genuinely implicit (smooth blends, twist, bend, noise...), which then stays with the voxel mesher.

const D2R = Math.PI / 180;
const clampN = (v, lo, hi, d) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const vec3 = (a, d) => [clampN(a && a[0], -1e3, 1e3, d[0]), clampN(a && a[1], -1e3, 1e3, d[1]), clampN(a && a[2], -1e3, 1e3, d[2])];
const subV = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dotV = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossV = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lenV = (a) => Math.hypot(a[0], a[1], a[2]);

export const CSG_LIMITS = { maxPolygons: 24000, maxSegments: 128, minSegments: 8 };

// ------------------------------------------------------------------ mesh helpers
const mesh = (p, i) => ({ p: p || [], i: i || [] });
export function meshBounds(m) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < m.p.length; k += 3) for (let d = 0; d < 3; d++) { const v = m.p[k + d]; if (v < lo[d]) lo[d] = v; if (v > hi[d]) hi[d] = v; }
  return [lo, hi];
}
/** Signed volume by the divergence theorem (positive for a closed, outward-wound mesh). */
export function meshVolume(m) {
  let v = 0;
  for (let t = 0; t < m.i.length; t += 3) {
    const a = 3 * m.i[t], b = 3 * m.i[t + 1], c = 3 * m.i[t + 2], P = m.p;
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  return v / 6;
}
const flipMesh = (m) => { const i = m.i.slice(); for (let t = 0; t < i.length; t += 3) { const x = i[t + 1]; i[t + 1] = i[t + 2]; i[t + 2] = x; } return mesh(m.p, i); };
const outward = (m) => (meshVolume(m) < 0 ? flipMesh(m) : m);
/** Apply p' = M p + t (M row-major 3x3). A mirroring transform (det < 0) re-winds the triangles so they still face out. */
export function transformMesh(m, M, t = [0, 0, 0]) {
  const p = new Array(m.p.length);
  for (let k = 0; k < m.p.length; k += 3) {
    const x = m.p[k], y = m.p[k + 1], z = m.p[k + 2];
    p[k] = M[0] * x + M[1] * y + M[2] * z + t[0]; p[k + 1] = M[3] * x + M[4] * y + M[5] * z + t[1]; p[k + 2] = M[6] * x + M[7] * y + M[8] * z + t[2];
  }
  const det = M[0] * (M[4] * M[8] - M[5] * M[7]) - M[1] * (M[3] * M[8] - M[5] * M[6]) + M[2] * (M[3] * M[7] - M[4] * M[6]);
  return det < 0 ? flipMesh(mesh(p, m.i)) : mesh(p, m.i.slice());
}
export function mergeMeshes(list) {
  const p = [], i = [];
  for (const m of list) { if (!m) continue; const o = p.length / 3; for (const v of m.p) p.push(v); for (const k of m.i) i.push(k + o); }
  return mesh(p, i);
}
// Rotation matrices in three.js' Euler XYZ order (a part's `rot` and an SDF `rotate` mean the same thing everywhere).
export const rotMat = (deg) => { const x = deg[0] * D2R, y = deg[1] * D2R, z = deg[2] * D2R; const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z); const ae = a * e, af = a * f, be = b * e, bf = b * f;
  return [c * e, -c * f, d, af + be * d, ae - bf * d, -b * c, bf - ae * d, be + af * d, a * c]; };
export const quatMat = (q) => { const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return [1 - (yy + zz), xy - wz, xz + wy, xy + wz, 1 - (xx + zz), yz - wx, xz - wy, yz + wx, 1 - (xx + yy)]; };
const axisMat = (axis, rad) => { const c = Math.cos(rad), s = Math.sin(rad); return axis === 0 ? [1, 0, 0, 0, c, -s, 0, s, c] : axis === 1 ? [c, 0, s, 0, 1, 0, -s, 0, c] : [c, -s, 0, s, c, 0, 0, 0, 1]; };
/** A rotation taking +y onto the unit vector n. */
function alignY(n) {
  const [x, y, z] = n, c = y;
  if (c > 1 - 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (c < -1 + 1e-12) return [1, 0, 0, 0, -1, 0, 0, 0, -1];
  // axis = y x n = (z, 0, -x) / s, angle acos(c): Rodrigues
  const s = Math.hypot(x, z), kx = z / s, kz = -x / s, v = 1 - c, sn = s;
  return [c + kx * kx * v, -kz * sn, kx * kz * v, kz * sn, c, -kx * sn, kx * kz * v, kx * sn, c + kz * kz * v];
}

// ------------------------------------------------------------------ 2D triangulation (ear clipping with hole bridging)
const area2 = (pts) => { let s = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += (pts[j][0] - pts[i][0]) * (pts[j][1] + pts[i][1]); return s / 2; };
/**
 * Triangulate a simple polygon with holes. outer and holes are arrays of [x, y]. Returns index triples into the concatenation
 * [outer..., hole0..., hole1...], wound counter-clockwise. Collinear points, bridge duplicates and touching holes are handled.
 */
export function triangulate2D(outer, holes = [], eps) {
  const ringOf = (ring, base, ccw) => {
    const out = [];
    ring.forEach((p, k) => { const q = out[out.length - 1], x = +p[0], y = +p[1]; if (!q || q.x !== x || q.y !== y) out.push({ x, y, i: base + k, prev: null, next: null }); });
    while (out.length > 1 && out[0].x === out[out.length - 1].x && out[0].y === out[out.length - 1].y) out.pop();
    if (out.length < 3) return null;
    const a = area2(out.map((p) => [p.x, p.y]));
    if (Math.abs(a) < 1e-24) return null;
    if ((a > 0) !== ccw) out.reverse();
    out.forEach((n, k) => { n.next = out[(k + 1) % out.length]; n.prev = out[(k + out.length - 1) % out.length]; });
    return out;
  };
  const outerRing = ringOf(outer, 0, true);
  if (!outerRing) return [];
  // collinearity tolerance (a distance): a vertex closer than this to the line through its neighbours is never an ear tip
  if (!(eps > 0)) { let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (const q of outer) { lo = [Math.min(lo[0], q[0]), Math.min(lo[1], q[1])]; hi = [Math.max(hi[0], q[0]), Math.max(hi[1], q[1])]; } eps = 1e-12 * Math.max(1e-9, Math.hypot(hi[0] - lo[0], hi[1] - lo[1])); }
  let head = outerRing[0];
  const cross2 = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const inTri = (a, b, c, p) => cross2(a, b, p) >= 0 && cross2(b, c, p) >= 0 && cross2(c, a, p) >= 0;
  // is the direction a -> b inside the polygon at vertex a?
  const locallyInside = (a, b) => (cross2(a.prev, a, a.next) >= 0 ? cross2(a, a.next, b) >= 0 && cross2(a.prev, a, b) >= 0 : cross2(a, b, a.prev) > 0 || cross2(a, a.next, b) > 0);
  // Bridge each hole, leftmost first, to a vertex of the outline it can see (a ray to -x, then the smallest-angle blocker).
  let base = outer.length;
  const leftmost = [];
  for (const h of holes) { const r = ringOf(h, base, false); base += h.length; if (!r) continue; let m = r[0]; for (const n of r) if (n.x < m.x || (n.x === m.x && n.y < m.y)) m = n; leftmost.push(m); }
  leftmost.sort((a, b) => a.x - b.x || a.y - b.y);
  for (const hm of leftmost) {
    let best = null, qx = -Infinity, n = head;
    do {
      const a = n, b = n.next;
      if (((a.y <= hm.y && b.y >= hm.y) || (b.y <= hm.y && a.y >= hm.y)) && a.y !== b.y) {
        const x = a.x + ((hm.y - a.y) * (b.x - a.x)) / (b.y - a.y);
        if (x <= hm.x && x > qx) { qx = x; best = a.x < b.x ? a : b; }
      }
      n = n.next;
    } while (n !== head);
    if (!best) continue; // a hole outside the outline is ignored
    const hit = { x: qx, y: hm.y };
    let m = best, tanMin = Infinity;
    n = head;
    do {
      if (n.x <= hm.x && n.x >= best.x && n.x !== hm.x && n !== best && inTri(hm.y < best.y ? hm : hit, best, hm.y < best.y ? hit : hm, n)) {
        const tan = Math.abs(hm.y - n.y) / (hm.x - n.x);
        if (locallyInside(n, hm) && (tan < tanMin || (tan === tanMin && n.x > m.x))) { m = n; tanMin = tan; }
      }
      n = n.next;
    } while (n !== head);
    // splice the hole in: m -> hm ... (around the hole) ... hm' -> m' -> (rest of the outline)
    const m2 = { x: m.x, y: m.y, i: m.i, prev: null, next: null }, h2 = { x: hm.x, y: hm.y, i: hm.i, prev: null, next: null };
    const mNext = m.next, hPrev = hm.prev;
    m.next = hm; hm.prev = m;
    hPrev.next = h2; h2.prev = hPrev;
    h2.next = m2; m2.prev = h2;
    m2.next = mNext; mNext.prev = m2;
  }
  // walk the bridged ring into an array and clip it
  const ring = []; { let n = head; do { ring.push({ x: n.x, y: n.y, i: n.i }); n = n.next; } while (n !== head); }
  const tris = [];
  earClip(ring, eps, tris, 0);
  return tris;
}
const cross2P = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
/** Ear clipping on one simple ring (array of {x, y, i}); on a stall it splits along a valid diagonal, so no vertex is ever dropped. */
function earClip(arr, eps, tris, depth) {
  if (arr.length < 3) return;
  const nodes = arr.map((p) => ({ x: p.x, y: p.y, i: p.i, prev: null, next: null }));
  nodes.forEach((n, k) => { n.next = nodes[(k + 1) % nodes.length]; n.prev = nodes[(k + nodes.length - 1) % nodes.length]; });
  let head = nodes[0], count = nodes.length;
  const same = (a, b) => a.x === b.x && a.y === b.y;
  // a vertex within eps of the ear (even just outside it, by rounding) blocks it: no diagonal may graze another vertex
  const nearTri = (a, b, c, p) => cross2P(a, b, p) >= -eps * Math.hypot(b.x - a.x, b.y - a.y) && cross2P(b, c, p) >= -eps * Math.hypot(c.x - b.x, c.y - b.y) && cross2P(c, a, p) >= -eps * Math.hypot(a.x - c.x, a.y - c.y);
  const convex = (a, b, c) => cross2P(a, b, c) > eps * Math.hypot(c.x - a.x, c.y - a.y);
  const isEar = (e) => {
    const a = e.prev, b = e, c = e.next;
    if (!convex(a, b, c)) return false;
    for (let n = c.next; n !== a; n = n.next) if (!same(n, a) && !same(n, b) && !same(n, c) && nearTri(a, b, c, n)) return false;
    return true;
  };
  const unlink = (e) => { e.prev.next = e.next; e.next.prev = e.prev; if (e === head) head = e.next; count--; };
  let ear = head, stall = 0;
  while (count > 3) {
    if (isEar(ear)) { tris.push(ear.prev.i, ear.i, ear.next.i); const nx = ear.next; unlink(ear); ear = nx; stall = 0; continue; }
    ear = ear.next;
    if (++stall < count) continue;
    // a full pass without an ear: split the ring along a diagonal that is inside, crosses no edge and grazes no vertex
    const R = []; { let n = head; do { R.push(n); n = n.next; } while (n !== head); }
    const d = depth < 64 ? findDiagonal(R, eps) : null;
    if (d) {
      const [i, j] = d;
      earClip(R.slice(i, j + 1), eps, tris, depth + 1);
      earClip([...R.slice(j), ...R.slice(0, i + 1)], eps, tris, depth + 1);
      return;
    }
    // genuinely degenerate (self-touching or collinear) rest: clip the most convex corner so we always terminate
    let n = head, pick = null, bestA = 0;
    do { const a = cross2P(n.prev, n, n.next); if (a > bestA && convex(n.prev, n, n.next)) { bestA = a; pick = n; } n = n.next; } while (n !== head);
    if (!pick) return;
    tris.push(pick.prev.i, pick.i, pick.next.i); ear = pick.next; unlink(pick); stall = 0;
  }
  if (count === 3 && convex(head.prev, head, head.next)) tris.push(head.prev.i, head.i, head.next.i);
}
function findDiagonal(R, eps) {
  const n = R.length;
  const segHit = (a, b, c, d) => { const d1 = cross2P(a, b, c), d2 = cross2P(a, b, d), d3 = cross2P(c, d, a), d4 = cross2P(c, d, b); return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0)); };
  const inside = (a, b) => { const p = a.prev || R[(R.indexOf(a) + n - 1) % n], q = a.next || R[(R.indexOf(a) + 1) % n]; return cross2P(p, a, q) >= 0 ? cross2P(a, q, b) > 0 && cross2P(p, a, b) > 0 : !(cross2P(a, q, b) <= 0 && cross2P(p, a, b) <= 0); };
  const inPoly = (x, y) => { let c = false; for (let k = 0, m = n - 1; k < n; m = k++) { const a = R[k], b = R[m]; if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c; } return c; };
  let best = null, bestScore = -Infinity;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const a = R[i], b = R[j];
    if (a.x === b.x && a.y === b.y) continue;
    if (!inside(a, b) || !inside(b, a)) continue;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    let ok = true;
    for (let k = 0; k < n && ok; k++) {
      const c = R[k], e = R[(k + 1) % n];
      if (k !== i && k !== j) { const t = ((c.x - a.x) * (b.x - a.x) + (c.y - a.y) * (b.y - a.y)) / (L * L); if (t > 0 && t < 1 && Math.abs(cross2P(a, b, c)) <= eps * L * 4) ok = false; }
      if (ok && k !== i && k !== j && (k + 1) % n !== i && (k + 1) % n !== j && segHit(a, b, c, e)) ok = false;
    }
    if (!ok || !inPoly((a.x + b.x) / 2, (a.y + b.y) / 2)) continue;
    // prefer balanced splits
    const score = -Math.abs((j - i) - n / 2);
    if (score > bestScore) { bestScore = score; best = [i, j]; }
  }
  return best;
}

// ------------------------------------------------------------------ tessellation: the SDF primitives as polyhedra (local frame, y up)
const segsFor = (r, o) => {
  const base = o && o.segments ? o.segments : Math.round((20 + 44 * Math.sqrt(Math.min(4, Math.max(0.01, r)))) * ((o && o.quality) || 1));
  return Math.max(CSG_LIMITS.minSegments, Math.min(CSG_LIMITS.maxSegments, 4 * Math.round(base / 4)));
};
/**
 * Surface of revolution about +y. profile: [[r, y], ...] from one pole to the other (r = 0 makes a single pole vertex), or a closed
 * loop when `closed`. n segments around. Always returned wound outward.
 */
export function revolve(profile, n, closed = false) {
  const p = [], i = [];
  const rings = profile.map(([r, y]) => {
    if (Math.abs(r) < 1e-12) { p.push(0, y, 0); return [p.length / 3 - 1]; }
    const ring = [];
    for (let k = 0; k < n; k++) { const t = (2 * Math.PI * k) / n; p.push(r * Math.cos(t), y, r * Math.sin(t)); ring.push(p.length / 3 - 1); }
    return ring;
  });
  const last = closed ? rings.length : rings.length - 1;
  for (let k = 0; k < last; k++) {
    const A = rings[k], B = rings[(k + 1) % rings.length];
    if (A.length === 1 && B.length === 1) continue;
    for (let j = 0; j < n; j++) {
      const a = A[j % A.length], b = A[(j + 1) % A.length], d = B[j % B.length], c = B[(j + 1) % B.length];
      if (A.length > 1 && B.length > 1) { i.push(a, d, c, a, c, b); }
      else if (A.length === 1) i.push(a, d, c);
      else i.push(a, d, b);
    }
  }
  return outward(mesh(p, i));
}
export function boxMeshT(sx, sy, sz) {
  const x = sx / 2, y = sy / 2, z = sz / 2;
  const p = [-x, -y, -z, x, -y, -z, x, y, -z, -x, y, -z, -x, -y, z, x, -y, z, x, y, z, -x, y, z];
  // quads CCW from outside: +x, -x, +y, -y, +z, -z
  const q = [[1, 2, 6, 5], [0, 4, 7, 3], [3, 7, 6, 2], [0, 1, 5, 4], [4, 5, 6, 7], [0, 3, 2, 1]], i = [];
  for (const [a, b, c, d] of q) i.push(a, b, c, a, c, d);
  return mesh(p, i);
}
/** A box with every edge rounded to radius r: flat faces stay single quads, the rounds are uniform arcs (no voxel stair-steps). */
export function roundedBoxMesh(sx, sy, sz, r, o) {
  const h = [sx / 2, sy / 2, sz / 2];
  r = Math.max(0, Math.min(r, h[0], h[1], h[2]));
  if (r < 1e-6) return boxMeshT(sx, sy, sz);
  const k = Math.max(2, Math.round(segsFor(r, o) / 8));
  const coords = h.map((hh) => {
    const inner = hh - r, band = [];
    for (let j = 1; j <= k; j++) band.push(inner + r * Math.tan((j / k) * (Math.PI / 4)));
    band[k - 1] = hh;
    const pos = inner > 1e-9 ? [inner, ...band] : band;
    return [...pos.map((v) => -v).reverse(), ...(inner > 1e-9 ? [] : [0]), ...pos].filter((v, j, a) => j === 0 || v - a[j - 1] > 1e-12);
  });
  const p = [], i = [], key = new Map();
  const vid = (x, y, z) => { const kk = x + "," + y + "," + z; let id = key.get(kk); if (id === undefined) { id = p.length / 3; key.set(kk, id); const c = [x, y, z].map((v, d) => Math.max(-(h[d] - r), Math.min(h[d] - r, v))); const dv = [x - c[0], y - c[1], z - c[2]], l = lenV(dv) || 1; p.push(c[0] + (dv[0] / l) * r, c[1] + (dv[1] / l) * r, c[2] + (dv[2] / l) * r); } return id; };
  // faces: [axis, sign, u axis, v axis] with e_u x e_v = sign * e_axis
  for (const [a, s, u, v] of [[0, 1, 1, 2], [0, -1, 2, 1], [1, 1, 2, 0], [1, -1, 0, 2], [2, 1, 0, 1], [2, -1, 1, 0]]) {
    const cu = coords[u], cv = coords[v];
    for (let iu = 0; iu < cu.length - 1; iu++) for (let iv = 0; iv < cv.length - 1; iv++) {
      const at = (U, V) => { const q = [0, 0, 0]; q[a] = s * h[a]; q[u] = cu[U]; q[v] = cv[V]; return vid(q[0], q[1], q[2]); };
      const A = at(iu, iv), B = at(iu + 1, iv), C = at(iu + 1, iv + 1), D = at(iu, iv + 1);
      i.push(A, B, C, A, C, D);
    }
  }
  return mesh(p, i);
}
const arc = (cx, cy, r, a0, a1, n) => { const out = []; const steps = Math.max(1, Math.ceil((Math.abs(a1 - a0) / (2 * Math.PI)) * n)); for (let j = 0; j <= steps; j++) { const t = a0 + ((a1 - a0) * j) / steps; out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); } return out; };
const dedupeProfile = (pts) => pts.filter((q, j) => j === 0 || Math.hypot(q[0] - pts[j - 1][0], q[1] - pts[j - 1][1]) > 1e-9);
export function sphereMeshT(r, o) { const n = segsFor(r, o); return revolve(dedupeProfile(arc(0, 0, r, -Math.PI / 2, Math.PI / 2, n)).map(([x, y], j, a) => [j === 0 || j === a.length - 1 ? 0 : x, y]), n); }
export function cylinderMeshT(rTop, rBot, h, round, o) {
  const n = segsFor(Math.max(rTop, rBot), o), y0 = -h / 2, y1 = h / 2;
  const rr = Math.max(0, Math.min(round || 0, rTop, rBot, h / 2));
  if (rr < 1e-6) return revolve([[0, y0], [rBot, y0], [rTop, y1], [0, y1]], n);
  const prof = [[0, y0], ...arc(rBot - rr, y0 + rr, rr, -Math.PI / 2, 0, n), ...arc(rTop - rr, y1 - rr, rr, 0, Math.PI / 2, n), [0, y1]];
  return revolve(dedupeProfile(prof), n);
}
export function capsuleMeshT(r, h, o) { const n = segsFor(r, o); const prof = [...arc(0, -h / 2, r, -Math.PI / 2, 0, n), ...arc(0, h / 2, r, 0, Math.PI / 2, n)]; return revolve(dedupeProfile(prof).map(([x, y], j, a) => [j === 0 || j === a.length - 1 ? 0 : x, y]), n); }
export function torusMeshT(R, r, o) { const n = segsFor(R + r, o), m = Math.max(8, Math.round(segsFor(r, o) * 0.75)); const prof = []; for (let j = 0; j < m; j++) { const t = (2 * Math.PI * j) / m; prof.push([R + r * Math.cos(t), r * Math.sin(t)]); } return revolve(prof, n, true); }
/** The hull of two spheres on the y axis (radius r1 at y = 0, r2 at y = L), optionally cut flat through the first centre (a cone). */
function roundConeProfile(r1, r2, L, n, flatBase) {
  if (Math.abs(r1 - r2) >= L) {
    // one sphere swallows the other: the hull is that sphere (cut flat through y = 0 for a cone, which makes a dome)
    const [cy, R] = r1 >= r2 ? [0, r1] : [L, r2];
    if (!flatBase) return dedupeProfile(arc(0, cy, R, -Math.PI / 2, Math.PI / 2, n)).map(([x, y], j, a) => [j === 0 || j === a.length - 1 ? 0 : x, y]);
    const a0 = Math.asin(Math.max(-1, Math.min(1, -cy / R)));
    return dedupeProfile([[0, 0], ...arc(0, cy, R, a0, Math.PI / 2, n)]).map(([x, y], j, a) => [j === a.length - 1 ? 0 : x, y]);
  }
  const al = Math.asin((r1 - r2) / L);
  const prof = flatBase ? [[0, 0], ...arc(0, 0, r1, 0, al, n)] : arc(0, 0, r1, -Math.PI / 2, al, n);
  prof.push(...arc(0, L, r2, al, Math.PI / 2, n));
  return dedupeProfile(prof).map(([x, y], j, a) => [(j === 0 && !flatBase) || j === a.length - 1 ? 0 : x, y]);
}
export function segmentMeshT(a, b, r1, r2, o) {
  const d = subV(b, a), L = lenV(d), n = segsFor(Math.max(r1, r2), o);
  if (L < 1e-9) return transformMesh(sphereMeshT(Math.max(r1, r2), o), [1, 0, 0, 0, 1, 0, 0, 0, 1], a);
  const local = revolve(roundConeProfile(r1, r2, L, n, false), n);
  return transformMesh(local, alignY([d[0] / L, d[1] / L, d[2] / L]), a);
}
export function coneMeshT(r, h, tip, o) {
  const n = segsFor(r, o), t = Math.max(0.0005, Math.min(tip || 0.0005, r));
  const local = revolve(roundConeProfile(r, t, h - t, n, true), n);
  return transformMesh(local, [1, 0, 0, 0, 1, 0, 0, 0, 1], [0, -h / 2, 0]);
}
export function octahedronMeshT(s) {
  const p = [s, 0, 0, -s, 0, 0, 0, s, 0, 0, -s, 0, 0, 0, s, 0, 0, -s], i = [];
  for (const [x, y, z] of [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]]) i.push(x, y, z);
  return outward(mesh(p, i));
}
export function pyramidMeshT(w, h) {
  const x = w / 2, y = h / 2;
  const p = [-x, -y, -x, x, -y, -x, x, -y, x, -x, -y, x, 0, y, 0];
  return outward(mesh(p, [0, 1, 2, 0, 2, 3, 0, 4, 1, 1, 4, 2, 2, 4, 3, 3, 4, 0]));
}
export function ellipsoidMeshT(radii, o) { const r = Math.max(radii[0], radii[1], radii[2]); return transformMesh(sphereMeshT(1, { ...o, segments: (o && o.segments) || segsFor(r, o) }), [radii[0], 0, 0, 0, radii[1], 0, 0, 0, radii[2]]); }

// ------------------------------------------------------------------ BSP boolean core
// A polygon is { v: [[x,y,z], ...] (convex, counter-clockwise from outside), p: plane {n, w}, s: source tag }.
const FRONT = 1, BACK = 2;
function planeOfPts(vs) {
  let x = 0, y = 0, z = 0, cx = 0, cy = 0, cz = 0;
  for (let k = 0; k < vs.length; k++) { const a = vs[k], b = vs[(k + 1) % vs.length]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); cx += a[0]; cy += a[1]; cz += a[2]; }
  const l = Math.hypot(x, y, z);
  if (l < 1e-20) return null;
  const n = [x / l, y / l, z / l];
  return { n, w: (n[0] * cx + n[1] * cy + n[2] * cz) / vs.length };
}
const FLIPPED = new WeakMap();
function flipPlane(pl) { let f = FLIPPED.get(pl); if (!f) { f = { n: [-pl.n[0], -pl.n[1], -pl.n[2]], w: -pl.w }; FLIPPED.set(pl, f); FLIPPED.set(f, pl); } return f; }
function splitPoly(pl, poly, cf, cb, f, b, eps) {
  const vs = poly.v, n = vs.length, ds = new Array(n), ts = new Array(n);
  let type = 0;
  for (let k = 0; k < n; k++) { const v = vs[k], d = pl.n[0] * v[0] + pl.n[1] * v[1] + pl.n[2] * v[2] - pl.w; const t = d < -eps ? BACK : d > eps ? FRONT : 0; ds[k] = d; ts[k] = t; type |= t; }
  if (type === 0) { (pl.n[0] * poly.p.n[0] + pl.n[1] * poly.p.n[1] + pl.n[2] * poly.p.n[2] > 0 ? cf : cb).push(poly); return; }
  if (type === FRONT) { f.push(poly); return; }
  if (type === BACK) { b.push(poly); return; }
  const fv = [], bv = [];
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n, ti = ts[k], tj = ts[j], vi = vs[k], vj = vs[j];
    if (ti !== BACK) fv.push(vi);
    if (ti !== FRONT) bv.push(vi);
    if ((ti | tj) === 3) { const t = ds[k] / (ds[k] - ds[j]); const v = [vi[0] + (vj[0] - vi[0]) * t, vi[1] + (vj[1] - vi[1]) * t, vi[2] + (vj[2] - vi[2]) * t]; fv.push(v); bv.push(v); }
  }
  if (fv.length >= 3) f.push({ v: fv, p: poly.p, s: poly.s });
  if (bv.length >= 3) b.push({ v: bv, p: poly.p, s: poly.s });
}
const newNode = () => ({ pl: null, front: null, back: null, polys: [] });
function pickSplitter(ps, eps) {
  if (ps.length <= 12) return ps[0].p;
  let best = ps[0].p, bestScore = Infinity;
  const tries = 6;
  for (let t = 0; t < tries; t++) {
    const cand = ps[Math.floor((t * ps.length) / tries)].p;
    let fr = 0, bk = 0, sp = 0;
    const stride = Math.max(1, Math.floor(ps.length / 96));
    for (let k = 0; k < ps.length; k += stride) {
      let type = 0;
      for (const v of ps[k].v) { const d = cand.n[0] * v[0] + cand.n[1] * v[1] + cand.n[2] * v[2] - cand.w; type |= d < -eps ? BACK : d > eps ? FRONT : 0; }
      if (type === 3) sp++; else if (type === FRONT) fr++; else if (type === BACK) bk++;
    }
    const score = sp * 6 + Math.abs(fr - bk);
    if (score < bestScore) { bestScore = score; best = cand; }
  }
  return best;
}
function build(node, polys, eps) {
  const stack = [[node, polys]];
  while (stack.length) {
    const [nd, ps] = stack.pop();
    if (!ps.length) continue;
    if (!nd.pl) nd.pl = pickSplitter(ps, eps);
    const f = [], b = [];
    for (const q of ps) splitPoly(nd.pl, q, nd.polys, nd.polys, f, b, eps);
    if (f.length) { if (!nd.front) nd.front = newNode(); stack.push([nd.front, f]); }
    if (b.length) { if (!nd.back) nd.back = newNode(); stack.push([nd.back, b]); }
  }
  return node;
}
/** The parts of `polys` outside the solid `node` (polygons that land in an empty back cell are inside and dropped). */
function clipPolys(node, polys, eps) {
  const out = [];
  // fast path: a polygon wholly outside the solid's bounding box is outside the solid (kept), or inside its complement (dropped)
  if (node.box) {
    const [lo, hi] = node.box, near = [];
    for (const q of polys) {
      let outside = false;
      for (let d = 0; d < 3 && !outside; d++) { let mn = Infinity, mx = -Infinity; for (const v of q.v) { if (v[d] < mn) mn = v[d]; if (v[d] > mx) mx = v[d]; } outside = mn > hi[d] || mx < lo[d]; }
      if (!outside) near.push(q); else if (!node.inv) out.push(q);
    }
    polys = near;
  }
  const stack = [[node, polys]];
  while (stack.length) {
    const [nd, ps] = stack.pop();
    if (!nd.pl) { for (const q of ps) out.push(q); continue; }
    const f = [], b = [];
    for (const q of ps) splitPoly(nd.pl, q, f, b, f, b, eps);
    if (nd.front) stack.push([nd.front, f]); else for (const q of f) out.push(q);
    if (nd.back) stack.push([nd.back, b]);
  }
  return out;
}
const eachNode = (node, fn) => { const st = [node]; while (st.length) { const n = st.pop(); fn(n); if (n.front) st.push(n.front); if (n.back) st.push(n.back); } };
const clipTo = (a, b, eps) => eachNode(a, (n) => { n.polys = clipPolys(b, n.polys, eps); });
const invert = (node) => (node.inv = !node.inv, eachNode(node, (n) => { n.polys = n.polys.map((q) => ({ v: q.v.slice().reverse(), p: flipPlane(q.p), s: q.s })); if (n.pl) n.pl = flipPlane(n.pl); const t = n.front; n.front = n.back; n.back = t; }));
const allPolys = (node) => { const out = []; eachNode(node, (n) => { for (const q of n.polys) out.push(q); }); return out; };

function meshToPolys(m, tag) {
  const out = [];
  for (let t = 0; t < m.i.length; t += 3) {
    const a = 3 * m.i[t], b = 3 * m.i[t + 1], c = 3 * m.i[t + 2];
    const v = [[m.p[a], m.p[a + 1], m.p[a + 2]], [m.p[b], m.p[b + 1], m.p[b + 2]], [m.p[c], m.p[c + 1], m.p[c + 2]]];
    const pl = planeOfPts(v);
    if (pl) out.push({ v, p: pl, s: m.s ? m.s[t / 3] : tag });
  }
  return out;
}
const scaleOf = (b) => Math.max(1e-3, Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1], b[1][2] - b[0][2]));
const boxesOverlap = (a, b, pad) => a[0].every((v, d) => v <= b[1][d] + pad && b[0][d] <= a[1][d] + pad);

/**
 * Exact boolean of two closed meshes: "union" | "subtract" | "intersect". Returns a closed mesh (welded, T-junctions repaired,
 * coplanar fragments dissolved) with a per-triangle source tag in `s` (0 = a, 1 = b), or null when the inputs exceed the budget.
 */
export function csg(kind, A, B, opts = {}) {
  // Borderline tolerance decisions are the only thing that can leave a stray edge, so a result that is not watertight is redone
  // at a perturbed tolerance and the best one is kept (with `closed` saying honestly whether it is).
  const base = opts.eps || 1e-7;
  let best = null;
  for (const f of [1, 3, 1 / 3, 10]) {
    const r = csgOnce(kind, A, B, { ...opts, eps: base * f });
    if (!r) return r;
    const d = edgeDefects(r);
    if (!best || d < best.d) best = { r, d };
    if (d === 0) break;
  }
  if (best.d > 0) { const filled = fillSmallHoles(best.r); const d = edgeDefects(filled); if (d < best.d) best = { r: Object.assign(filled, { s: filled.s }), d }; }
  best.r.closed = best.d === 0;
  return best.r;
}
/** Close tiny boundary loops (a few open edges left by a borderline decision) with a fan, wound to twin the open edges. */
export function fillSmallHoles(m, maxLoop = 16) {
  const dir = new Set();
  for (let t = 0; t < m.i.length; t += 3) for (let k = 0; k < 3; k++) dir.add(m.i[t + k] * 4294967296 + m.i[t + (k + 1) % 3]);
  const next = new Map();
  for (const key of dir) { const a = Math.floor(key / 4294967296), b = key - a * 4294967296; if (!dir.has(b * 4294967296 + a)) { if (next.has(b)) return m; next.set(b, a); } }
  if (!next.size) return m;
  const i = m.i.slice(), s = m.s ? m.s.slice() : null, seen = new Set();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = []; let v = start;
    while (v !== undefined && !seen.has(v) && loop.length <= maxLoop) { seen.add(v); loop.push(v); v = next.get(v); }
    if (v !== start || loop.length < 3 || loop.length > maxLoop) continue;
    for (let k = 1; k + 1 < loop.length; k++) { i.push(loop[0], loop[k], loop[k + 1]); if (s) s.push(s[0] ?? 0); }
  }
  const out = mesh(m.p, i); if (s) out.s = s; return out;
}
/** Directed-edge defects: edges without a reverse twin plus edges used twice the same way (0 = closed, consistently oriented). */
export function edgeDefects(m) {
  const dir = new Map();
  for (let t = 0; t < m.i.length; t += 3) for (let k = 0; k < 3; k++) { const a = m.i[t + k], b = m.i[t + (k + 1) % 3], key = a * 4294967296 + b; dir.set(key, (dir.get(key) || 0) + 1); }
  let bad = 0;
  for (const [key, c] of dir) { const a = Math.floor(key / 4294967296), b = key - a * 4294967296; if (c > 1) bad += c - 1; if (!dir.has(b * 4294967296 + a)) bad++; }
  return bad;
}
function csgOnce(kind, A, B, opts) {
  const ba = meshBounds(A), bb = meshBounds(B), scale = Math.max(scaleOf(ba), scaleOf(bb)), eps = opts.eps * Math.max(1, scale);
  if ((A.i.length + B.i.length) / 3 > CSG_LIMITS.maxPolygons) return null;
  const tagA = A.s ? null : 0, tagB = B.s ? null : 1;
  if (!boxesOverlap(ba, bb, eps)) {
    const merged = kind === "union" ? mergeMeshes([A, B]) : kind === "subtract" ? A : mesh();
    if (kind === "union") merged.s = [...(A.s || A.i.filter((_, k) => k % 3 === 0).map(() => 0)), ...(B.s || B.i.filter((_, k) => k % 3 === 0).map(() => 1))];
    return merged;
  }
  const a = build(newNode(), meshToPolys(A, tagA), eps), b = build(newNode(), meshToPolys(B, tagB), eps);
  const pad = (bx) => [bx[0].map((v) => v - eps * 4), bx[1].map((v) => v + eps * 4)];
  a.box = pad(ba); b.box = pad(bb); a.inv = false; b.inv = false;
  if (kind === "union") { clipTo(a, b, eps); clipTo(b, a, eps); invert(b); clipTo(b, a, eps); invert(b); build(a, allPolys(b), eps); }
  else if (kind === "subtract") { invert(a); clipTo(a, b, eps); clipTo(b, a, eps); invert(b); clipTo(b, a, eps); invert(b); build(a, allPolys(b), eps); invert(a); }
  else { invert(a); clipTo(b, a, eps); invert(b); clipTo(a, b, eps); clipTo(b, a, eps); build(a, allPolys(b), eps); invert(a); }
  return polysToMesh(allPolys(a), eps, opts);
}

// ------------------------------------------------------------------ polygons back to a clean, closed triangle mesh
/** Weld (tolerance), repair T-junctions, dissolve coplanar fragments and triangulate. */
export function polysToMesh(polys, eps, opts = {}) {
  // Two tolerances: welding only absorbs floating-point noise (so it never drags a vertex off the line it lies on), while
  // T-junction stitching is 5x wider (so every vertex that lies on an edge, up to that noise plus the weld, is found on it).
  const tolW = eps * 2, tol = eps * 10, cell = Math.max(tolW * 2, 1e-12);
  const P = [], grid = new Map();
  const gk = (x, y, z) => x + "," + y + "," + z;
  const weld = (v) => {
    const gx = Math.floor(v[0] / cell), gy = Math.floor(v[1] / cell), gz = Math.floor(v[2] / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const list = grid.get(gk(gx + dx, gy + dy, gz + dz));
      if (list) for (const id of list) { const ex = P[3 * id] - v[0], ey = P[3 * id + 1] - v[1], ez = P[3 * id + 2] - v[2]; if (ex * ex + ey * ey + ez * ez <= tolW * tolW) return id; }
    }
    const id = P.length / 3; P.push(v[0], v[1], v[2]);
    const k = gk(gx, gy, gz); (grid.get(k) || grid.set(k, []).get(k)).push(id);
    return id;
  };
  let faces = [];
  for (const q of polys) {
    const ids = [];
    for (const v of q.v) { const id = weld(v); if (ids[ids.length - 1] !== id) ids.push(id); }
    while (ids.length > 1 && ids[0] === ids[ids.length - 1]) ids.pop();
    if (new Set(ids).size >= 3) faces.push({ v: ids, p: q.p, s: q.s });
  }
  // T-junctions: a vertex lying inside another face's edge is inserted into that edge (so both sides share it and the mesh closes)
  const nV = P.length / 3;
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < nV; k++) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], P[3 * k + d]); hi[d] = Math.max(hi[d], P[3 * k + d]); }
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9), gcell = span / Math.max(4, Math.min(96, Math.cbrt(nV) * 2));
  const vg = new Map();
  const cellOf = (x, y, z) => [Math.floor((x - lo[0]) / gcell), Math.floor((y - lo[1]) / gcell), Math.floor((z - lo[2]) / gcell)];
  for (let k = 0; k < nV; k++) { const c = cellOf(P[3 * k], P[3 * k + 1], P[3 * k + 2]); const key = gk(c[0], c[1], c[2]); (vg.get(key) || vg.set(key, []).get(key)).push(k); }
  const onEdge = (a, b) => {
    const ax = P[3 * a], ay = P[3 * a + 1], az = P[3 * a + 2], dx = P[3 * b] - ax, dy = P[3 * b + 1] - ay, dz = P[3 * b + 2] - az, L2 = dx * dx + dy * dy + dz * dz;
    if (L2 < tol * tol) return [];
    const c0 = cellOf(Math.min(ax, ax + dx) - tol, Math.min(ay, ay + dy) - tol, Math.min(az, az + dz) - tol), c1 = cellOf(Math.max(ax, ax + dx) + tol, Math.max(ay, ay + dy) + tol, Math.max(az, az + dz) + tol);
    const hits = [];
    if ((c1[0] - c0[0] + 1) * (c1[1] - c0[1] + 1) * (c1[2] - c0[2] + 1) > 4096) {
      for (let k = 0; k < nV; k++) test(k);
    } else for (let x = c0[0]; x <= c1[0]; x++) for (let y = c0[1]; y <= c1[1]; y++) for (let z = c0[2]; z <= c1[2]; z++) { const list = vg.get(gk(x, y, z)); if (list) for (const k of list) test(k); }
    function test(k) {
      if (k === a || k === b) return;
      const px = P[3 * k] - ax, py = P[3 * k + 1] - ay, pz = P[3 * k + 2] - az, t = (px * dx + py * dy + pz * dz) / L2;
      if (t <= 1e-9 || t >= 1 - 1e-9) return;
      const ex = px - t * dx, ey = py - t * dy, ez = pz - t * dz;
      if (ex * ex + ey * ey + ez * ez <= tol * tol) hits.push([t, k]);
    }
    return hits.sort((u, w) => u[0] - w[0]).map((h) => h[1]);
  };
  const edgeCache = new Map();
  const split = [];
  for (const f of faces) {
    const out = [];
    for (let k = 0; k < f.v.length; k++) {
      const a = f.v[k], b = f.v[(k + 1) % f.v.length];
      out.push(a);
      const key = a < b ? a + "_" + b : b + "_" + a;
      let mids = edgeCache.get(key);
      if (!mids) { mids = onEdge(Math.min(a, b), Math.max(a, b)); edgeCache.set(key, mids); }
      if (mids.length) { if (a < b) out.push(...mids); else for (let j = mids.length - 1; j >= 0; j--) out.push(mids[j]); }
    }
    // a thin sliver can now pass through one of its own corners: cut it there into simple loops (zero-width spikes vanish)
    for (const loop of simpleLoops(out)) split.push({ v: loop, p: f.p, s: f.s });
  }
  faces = split;
  const tris = [], src = [];
  const emitPoly = (ids, n, s) => {
    // project to 2D (drop the dominant normal axis, keep the winding) and ear-clip: collinear T-junction points stay on the
    // boundary and no diagonal may run through one, so no zero-area triangle and no skipped vertex
    if (ids.length === 3) { const A = [P[3 * ids[0]], P[3 * ids[0] + 1], P[3 * ids[0] + 2]], B = [P[3 * ids[1]], P[3 * ids[1] + 1], P[3 * ids[1] + 2]], C = [P[3 * ids[2]], P[3 * ids[2] + 1], P[3 * ids[2] + 2]]; if (lenV(crossV(subV(B, A), subV(C, A))) > tol * tol) { tris.push(ids[0], ids[1], ids[2]); src.push(s); } return; }
    const ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
    const u = (ax + 1) % 3, w = (ax + 2) % 3, flip = n[ax] < 0;
    const pts = ids.map((id) => (flip ? [P[3 * id + w], P[3 * id + u]] : [P[3 * id + u], P[3 * id + w]]));
    const want = area2(pts);
    if (want <= tol * tol) return; // a zero-area sliver: its neighbours already share all of its vertices
    const t = triangulate2D(pts, [], tol * 1e-3);
    let got = 0;
    const start = tris.length, startS = src.length;
    for (let j = 0; j < t.length; j += 3) {
      const A = pts[t[j]], B = pts[t[j + 1]], C = pts[t[j + 2]];
      got += ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])) / 2;
      tris.push(ids[t[j]], ids[t[j + 1]], ids[t[j + 2]]); src.push(s);
    }
    if (Math.abs(got - want) > Math.max(tol * tol, want * 1e-6)) {
      // not covered exactly (a self-touching sliver): fan from an added centre point, which is always valid for a convex face
      tris.length = start; src.length = startS;
      let cx = 0, cy = 0, cz = 0; for (const id of ids) { cx += P[3 * id]; cy += P[3 * id + 1]; cz += P[3 * id + 2]; }
      const c = P.length / 3; P.push(cx / ids.length, cy / ids.length, cz / ids.length);
      for (let k = 0; k < ids.length; k++) { const a = ids[k], b = ids[(k + 1) % ids.length]; if (a !== b) { tris.push(c, a, b); src.push(s); } }
    }
  };
  if (opts.dissolve === false) { for (const f of faces) emitPoly(f.v, f.p.n, f.s); return Object.assign(mesh(P, tris), { s: src }); }
  dissolveFaces(faces, P, tol, emitPoly, tris, src);
  return compact(Object.assign(mesh(P, tris), { s: src }));
}
/** Split a cyclic vertex list at repeated vertices into simple loops; loops with fewer than 3 vertices (spikes) are dropped. */
function simpleLoops(ids) {
  const out = [], stack = [], at = new Map();
  for (const v of ids) {
    if (at.has(v)) {
      const s = at.get(v), loop = stack.splice(s + 1);
      for (const u of loop) at.delete(u);
      loop.unshift(v);
      if (loop.length >= 3) out.push(loop);
      continue;
    }
    at.set(v, stack.length); stack.push(v);
  }
  if (stack.length >= 3) out.push(stack);
  return out;
}
/** Merge edge-connected coplanar fragments (same plane, same source) and re-triangulate each region once: big flat faces stay few triangles. */
function dissolveFaces(faces, P, tol, emitPoly, tris, src) {
  const groups = new Map();
  const qn = (v) => Math.round(v * 1e5);
  faces.forEach((f, k) => {
    const key = qn(f.p.n[0]) + "," + qn(f.p.n[1]) + "," + qn(f.p.n[2]) + "," + Math.round(f.p.w / (tol * 16)) + "|" + f.s;
    (groups.get(key) || groups.set(key, []).get(key)).push(k);
  });
  for (const list of groups.values()) {
    if (list.length === 1) { const f = faces[list[0]]; emitPoly(f.v, f.p.n, f.s); continue; }
    // directed edges inside the group; an edge used in both directions is interior
    const dir = new Map();
    for (const k of list) { const v = faces[k].v; for (let j = 0; j < v.length; j++) { const a = v[j], b = v[(j + 1) % v.length]; dir.set(a + "_" + b, (dir.get(a + "_" + b) || 0) + 1); } }
    const boundary = new Map(); let bad = false;
    for (const [key, c] of dir) {
      const [a, b] = key.split("_").map(Number);
      const back = dir.get(b + "_" + a) || 0;
      if (c === back) continue;
      if (c - back !== 1 || boundary.has(a)) { bad = true; break; }
      boundary.set(a, b);
    }
    const n = faces[list[0]].p.n;
    const fallback = () => { for (const k of list) emitPoly(faces[k].v, faces[k].p.n, faces[k].s); };
    if (bad || !boundary.size) { fallback(); continue; }
    const loops = [], seen = new Set();
    for (const start of boundary.keys()) {
      if (seen.has(start)) continue;
      const loop = []; let v = start, guard = boundary.size + 2;
      while (!seen.has(v) && guard-- > 0) { seen.add(v); loop.push(v); v = boundary.get(v); if (v === undefined) { bad = true; break; } }
      if (bad || v !== start) { bad = true; break; }
      loops.push(loop);
    }
    if (bad) { fallback(); continue; }
    // project to 2D (drop the dominant normal axis, keeping orientation)
    const ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2;
    const u = (ax + 1) % 3, w = (ax + 2) % 3, sgn = n[ax] >= 0 ? 1 : -1;
    const to2 = (id) => (sgn > 0 ? [P[3 * id + u], P[3 * id + w]] : [P[3 * id + w], P[3 * id + u]]);
    const rings = loops.map((l) => ({ ids: l, pts: l.map(to2) })).map((r) => ({ ...r, a: area2(r.pts) }));
    const outers = rings.filter((r) => r.a > 0), holes = rings.filter((r) => r.a < 0);
    if (!outers.length) { fallback(); continue; }
    const inside = (pt, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
    const assign = outers.map(() => []);
    for (const h of holes) {
      // the smallest outer ring that contains a point of the hole
      let best = -1, bestA = Infinity;
      const probe = h.pts[0];
      outers.forEach((o, k) => { if (o.a < bestA && inside(probe, o.pts)) { best = k; bestA = o.a; } });
      if (best < 0) { bad = true; break; }
      assign[best].push(h);
    }
    if (bad) { fallback(); continue; }
    const start = tris.length, startS = src.length;
    let areaIn = 0, areaOut = 0;
    for (const r of rings) areaIn += r.a;
    outers.forEach((o, k) => {
      const ids = [...o.ids, ...assign[k].flatMap((h) => h.ids)];
      const t = triangulate2D(o.pts, assign[k].map((h) => h.pts), tol * 1e-3);
      for (let j = 0; j < t.length; j += 3) {
        const a = ids[t[j]], b = ids[t[j + 1]], c = ids[t[j + 2]];
        if (a === b || b === c || a === c) continue;
        const A = to2(a), B = to2(b), C = to2(c), ar = ((B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])) / 2;
        if (ar <= 0) continue;
        areaOut += ar; tris.push(a, b, c); src.push(faces[list[0]].s);
      }
    });
    // a region the triangulator could not cover exactly falls back to the original fragments
    if (Math.abs(areaOut - areaIn) > Math.max(1e-9, Math.abs(areaIn) * 1e-6)) { tris.length = start; src.length = startS; fallback(); }
  }
}
/** Drop unreferenced vertices. */
function compact(m) {
  const map = new Int32Array(m.p.length / 3).fill(-1), p = [], i = [];
  for (const k of m.i) { if (map[k] < 0) { map[k] = p.length / 3; p.push(m.p[3 * k], m.p[3 * k + 1], m.p[3 * k + 2]); } i.push(map[k]); }
  const out = mesh(p, i); if (m.s) out.s = m.s; return out;
}

/** Union of many meshes: bounding-box-disjoint groups are concatenated, overlapping ones are merged with exact booleans. */
export function unionAll(list, opts) {
  const items = list.filter((m) => m && m.i.length).map((m) => ({ m, b: meshBounds(m) }));
  if (!items.length) return mesh();
  const groups = [];
  for (const it of items) {
    const hit = groups.filter((g) => boxesOverlap(g.b, it.b, 0));
    if (!hit.length) { groups.push({ items: [it], b: it.b }); continue; }
    const g = hit[0]; g.items.push(it); g.b = [g.b[0].map((v, d) => Math.min(v, it.b[0][d])), g.b[1].map((v, d) => Math.max(v, it.b[1][d]))];
    for (const o of hit.slice(1)) { g.items.push(...o.items); g.b = [g.b[0].map((v, d) => Math.min(v, o.b[0][d])), g.b[1].map((v, d) => Math.max(v, o.b[1][d]))]; groups.splice(groups.indexOf(o), 1); }
  }
  const out = [];
  for (const g of groups) {
    let acc = g.items[0].m;
    for (const it of g.items.slice(1)) { acc = csg("union", acc, it.m, opts); if (!acc) return null; }
    out.push(acc);
  }
  return mergeMeshes(out);
}

// ------------------------------------------------------------------ SDF graph -> exact polyhedron
/**
 * Mesh an SDF tree exactly when it is made of hard booleans, rigid/scale transforms, mirror, repeat, polar and these primitives:
 * sphere, ellipsoid, box (round), cylinder (round), capsule, cone (tip), segment, torus, octahedron, pyramid; plus a plane as
 * a cutting half-space, and offset/shell of the primitives where the result is again a primitive. Returns null otherwise.
 * opts: { segments?, quality? }.
 */
/** True when exactSdf can mesh the tree (checked without meshing): hard booleans, rigid/scale/pattern transforms, polyhedral primitives. */
export function isExactSdf(node, depth = 0, inCut = false) {
  if (!node || typeof node !== "object" || depth > 16) return false;
  if (node.prim) return node.prim === "plane" ? inCut : ["sphere", "ellipsoid", "box", "cylinder", "capsule", "cone", "segment", "torus", "octahedron", "pyramid"].includes(node.prim);
  const kids = Array.isArray(node.of) ? node.of : node.of ? [node.of] : [];
  if (!kids.length) return false;
  if (node.op) {
    const op = String(node.op);
    if (!/^(union|add|subtract|difference|cut|intersect|common)$/.test(op)) return false;
    const cut = !/^(union|add)$/.test(op);
    return kids.every((c, k) => isExactSdf(c, depth + 1, cut && (op.startsWith("i") || op === "common" || k > 0))) && kids.some((c) => !(c && c.prim === "plane"));
  }
  if (node.mod) {
    const m = String(node.mod), child = kids[0];
    if (/^(offset|round|inflate)$/.test(m)) return !!(child && child.prim && /^(sphere|box|cylinder|capsule|torus|segment)$/.test(child.prim));
    if (/^(shell|hollow|onion)$/.test(m)) return !!(child && child.prim && /^(sphere|box|cylinder|capsule|torus|segment)$/.test(child.prim));
    if (/^(translate|rotate|scale|mirror|repeat|polar)$/.test(m)) return isExactSdf(child, depth + 1, false);
    return false;
  }
  return false;
}
// Through-cut crossing one side of a rectangular prism. Clip the cutter's clockwise
// contour against the side, splice it into the box perimeter and extrude once.
// A corner crossing, an internal pocket or a tilted tool remains a general CSG job.
function notch(tree, opts) {
  if (tree.op !== "subtract" || tree.of?.length !== 2) return null;
  const [base, placement] = tree.of;
  if (base.prim !== "box" || base.round || !base.size || placement.mod !== "translate") return null;
  let cutter = placement.of[0];
  if (cutter.mod === "rotate" && cutter.quat?.slice(0,3).every(v=>Math.abs(v)<1e-9)) cutter=cutter.of[0];
  const [x,y,z]=placement.by, [w,h,d]=base.size.map(t=>t/2);
  const round=cutter.prim==="cylinder";
  if (!cutter || cutter.round || (!round && cutter.prim!=="box")) return null;
  const [a,b,c]=round?[cutter.r,cutter.h/2,cutter.r]:cutter.size.map(t=>t/2);
  if (b<h+Math.abs(y)) return null;
  const sides=[-z+c-d,x+a-w,z+c-d,-x+a-w];
  const edge=sides.findIndex(v=>v>1e-7);
  if (edge<0 || sides.some((v,j)=>j!==edge&&v>=-1e-7)) return null;
  const rect=[[-w,-d],[w,-d],[w,d],[-w,d]];
  const count=round?segsFor(a,opts):4;
  const points=round?Array.from({length:count},(_,k)=>{
    const theta=-2*Math.PI*k/count;
    return [x+a*Math.cos(theta),z+c*Math.sin(theta)];
  }):[[x-a,z-c],[x-a,z+c],[x+a,z+c],[x+a,z-c]];
  const dist=([u,v])=>[d+v,w-u,d-v,w+u][edge];
  const eps=1e-9, start=points.findIndex(p=>dist(p)<-eps), arc=[];
  if(start<0) return null;
  for(let j=0;j<count;j++){
    const u=points[(start+j)%count],v=points[(start+j+1)%count],r=dist(u),s=dist(v);
    if((r>eps&&s< -eps)||(s>eps&&r< -eps)){
      const t=r/(r-s);
      arc.push([u[0]+(v[0]-u[0])*t,u[1]+(v[1]-u[1])*t]);
    }
    if(s>=-eps) arc.push(v);
  }
  if(arc.length<3) return null;
  rect.splice(edge+1,0,...arc);
  const cap=triangulate2D(rect),n=rect.length,p=[],i=[];
  if(cap.length!==3*(n-2)) return null;
  for(const level of [-h,h]) for(const [u,v] of rect) p.push(u,level,v);
  for(let k=0;k<cap.length;k+=3) i.push(cap[k],cap[k+1],cap[k+2],n+cap[k],n+cap[k+2],n+cap[k+1]);
  for(let k=0;k<n;k++){const j=(k+1)%n;i.push(k,k+n,j+n,k,j+n,j);}
  return {p,i,closed:true};
}

export function exactSdf(tree, opts = {}) {
  if (!isExactSdf(tree)) return null;
  const budget = { polys: 0 };
  try {
    const m = notch(tree, opts) ?? exactNode(tree, opts, 0, budget);
    if (!m || !m.i.length) return null;
    return m;
  } catch (_) { return null; }
}
function primMesh(n, o) {
  switch (n.prim) {
    case "sphere": return sphereMeshT(clampN(n.r, 0.001, 200, 0.5), o);
    case "ellipsoid": { const r = vec3(n.radii || n.size, [0.5, 0.5, 0.5]).map((v) => Math.max(v, 0.001)); return ellipsoidMeshT(r, o); }
    case "box": { const s = vec3(n.size, [1, 1, 1]), rr = clampN(n.round, 0, Math.min(s[0], s[1], s[2]) / 2, 0); return rr > 1e-6 ? roundedBoxMesh(s[0], s[1], s[2], rr, o) : boxMeshT(s[0], s[1], s[2]); }
    case "cylinder": { const r = clampN(n.r, 0.001, 200, 0.4), h = clampN(n.h, 0.001, 400, 1), rr = clampN(n.round, 0, Math.min(r, h / 2), 0); return cylinderMeshT(r, r, h, rr, o); }
    case "capsule": return capsuleMeshT(clampN(n.r, 0.001, 100, 0.25), clampN(n.h, 0, 400, 1), o);
    case "cone": return coneMeshT(clampN(n.r, 0.001, 100, 0.5), clampN(n.h, 0.001, 400, 1), clampN(n.tip, 0.0005, 100, 0.0005), o);
    case "segment": return segmentMeshT(vec3(n.a, [0, -0.5, 0]), vec3(n.b, [0, 0.5, 0]), clampN(n.r1 === undefined ? n.r : n.r1, 0.0005, 100, 0.2), clampN(n.r2 === undefined ? n.r : n.r2, 0.0005, 100, 0.2), o);
    case "torus": return torusMeshT(clampN(n.R, 0.001, 100, 0.5), clampN(n.r, 0.001, 100, 0.15), o);
    case "octahedron": return octahedronMeshT(clampN(n.s, 0.001, 100, 0.6));
    case "pyramid": return pyramidMeshT(clampN(n.w, 0.001, 100, 1), clampN(n.h, 0.001, 100, 1));
    default: return null;
  }
}
/** offset / shell of a primitive that stays the same kind of primitive (inflating a rounded box is a rounder, bigger box...). */
function offsetPrim(n, r) {
  const p = n.prim;
  if (p === "sphere") { const v = clampN(n.r, 0.001, 200, 0.5) + r; return v > 0.001 ? { prim: "sphere", r: v } : null; }
  if (p === "box") { const s = vec3(n.size, [1, 1, 1]), rr = clampN(n.round, 0, Math.min(s[0], s[1], s[2]) / 2, 0); const ns = s.map((v) => v + 2 * r); if (ns.some((v) => v <= 0.002)) return null; return { prim: "box", size: ns, round: Math.max(0, rr + r) }; }
  if (p === "cylinder") { const rad = clampN(n.r, 0.001, 200, 0.4), h = clampN(n.h, 0.001, 400, 1), rr = clampN(n.round, 0, Math.min(rad, h / 2), 0); if (rad + r <= 0.001 || h + 2 * r <= 0.002) return null; return { prim: "cylinder", r: rad + r, h: h + 2 * r, round: Math.max(0, rr + r) }; }
  if (p === "capsule") { const v = clampN(n.r, 0.001, 100, 0.25) + r; return v > 0.001 ? { prim: "capsule", r: v, h: clampN(n.h, 0, 400, 1) } : null; }
  if (p === "torus") { const v = clampN(n.r, 0.001, 100, 0.15) + r; return v > 0.001 ? { prim: "torus", R: clampN(n.R, 0.001, 100, 0.5), r: v } : null; }
  if (p === "segment") { const r1 = clampN(n.r1 === undefined ? n.r : n.r1, 0.0005, 100, 0.2) + r, r2 = clampN(n.r2 === undefined ? n.r : n.r2, 0.0005, 100, 0.2) + r; return r1 > 0.0005 && r2 > 0.0005 ? { prim: "segment", a: n.a, b: n.b, r1, r2 } : null; }
  return null;
}
function exactNode(node, o, depth, budget) {
  if (!node || typeof node !== "object" || depth > 16) return null;
  const count = (m) => { if (m) { budget.polys += m.i.length / 3; if (budget.polys > CSG_LIMITS.maxPolygons) throw new Error("budget"); } return m; };
  if (node.prim) return node.prim === "plane" ? null : count(primMesh(node, o));
  const kids = Array.isArray(node.of) ? node.of : node.of ? [node.of] : [];
  if (node.op) {
    const op = String(node.op);
    const hard = /^(union|add|subtract|difference|cut|intersect|common)$/.test(op);
    if (!hard || !kids.length) return null;
    // a plane child is a cutting half-space: realise it as a big box behind the plane, sized from the other children
    const solids = kids.map((c) => (c && c.prim === "plane" ? null : exactNode(c, o, depth + 1, budget)));
    if (kids.some((c, k) => !solids[k] && !(c && c.prim === "plane"))) return null;
    const real = solids.filter(Boolean);
    if (!real.length) return null;
    const bb = real.map(meshBounds).reduce((acc, b) => [acc[0].map((v, d) => Math.min(v, b[0][d])), acc[1].map((v, d) => Math.max(v, b[1][d]))]);
    const halfSpace = (pn) => {
      const nn = vec3(pn.n, [0, 1, 0]), l = Math.hypot(nn[0], nn[1], nn[2]) || 1, dir = nn.map((v) => v / l), d = clampN(pn.d, -1e3, 1e3, 0);
      const H = 2 * (scaleOf(bb) + Math.abs(d) + lenV(bb[0]) + lenV(bb[1])) + 1;
      const c = dir.map((v) => v * (d - H));
      return transformMesh(boxMeshT(2 * H, 2 * H, 2 * H), alignY(dir), c);
    };
    const all = kids.map((c, k) => solids[k] || (c && c.prim === "plane" ? (op.startsWith("u") || op === "add" ? null : count(halfSpace(c))) : null));
    if (all.some((m) => !m)) return null;
    if (op === "union" || op === "add") return count(unionAll(all, o));
    if (op === "intersect" || op === "common") { let acc = all[0]; for (const m of all.slice(1)) { acc = csg("intersect", acc, m, o); if (!acc) return null; } return count(acc); }
    // subtract: base minus the union of the rest
    const rest = all.length > 2 ? unionAll(all.slice(1), o) : all[1];
    if (!rest) return null;
    return count(csg("subtract", all[0], rest, o));
  }
  if (node.mod) {
    const m = String(node.mod), child = kids[0];
    if (!child) return null;
    if ((m === "offset" || m === "round" || m === "inflate") && child.prim) { const nn = offsetPrim(child, clampN(node.r, -50, 50, 0.05)); return nn ? count(primMesh(nn, o)) : null; }
    if ((m === "shell" || m === "hollow" || m === "onion") && child.prim) {
      const t = clampN(node.t === undefined ? node.thickness : node.t, 0.0005, 50, 0.05);
      const inner = offsetPrim(child, -t);
      if (!inner) return null;
      const outer = primMesh(child, o), hole = primMesh(inner, o);
      return outer && hole ? count(csg("subtract", outer, hole, o)) : null;
    }
    const inner = exactNode(child, o, depth + 1, budget);
    if (!inner) return null;
    switch (m) {
      case "translate": return transformMesh(inner, [1, 0, 0, 0, 1, 0, 0, 0, 1], vec3(node.by, [0, 0, 0]));
      case "rotate": return transformMesh(inner, Array.isArray(node.quat) && node.quat.length === 4 ? quatMat(node.quat) : rotMat(vec3(node.deg, [0, 0, 0])));
      case "scale": {
        const s = (node.by === undefined ? [1, 1, 1] : Array.isArray(node.by) ? vec3(node.by, [1, 1, 1]) : [node.by, node.by, node.by]).map((v) => (Math.abs(v) < 0.001 ? (v < 0 ? -0.001 : 0.001) : v));
        return transformMesh(inner, [s[0], 0, 0, 0, s[1], 0, 0, 0, s[2]]);
      }
      case "mirror": {
        // f(|x|): keep the positive half and reflect it
        const ax = node.axis === "y" ? 1 : node.axis === "z" ? 2 : 0, b = meshBounds(inner), M = [1, 0, 0, 0, 1, 0, 0, 0, 1]; M[ax * 4] = -1;
        let half = inner;
        if (b[0][ax] < -1e-9) {
          if (b[1][ax] <= 1e-9) return null; // nothing on the kept side
          const H = scaleOf(b) * 2 + 1, c = [0, 0, 0]; c[ax] = H;
          half = csg("intersect", inner, transformMesh(boxMeshT(2 * H, 2 * H, 2 * H), [1, 0, 0, 0, 1, 0, 0, 0, 1], c), o);
          if (!half) return null;
        }
        return count(unionAll([half, transformMesh(half, M)], o));
      }
      case "repeat": {
        const s = vec3(node.spacing, [1, 0, 0]), c = [0, 1, 2].map((k) => Math.round(clampN(node.count && node.count[k], 1, 12, k === 0 ? 3 : 1)));
        const copies = [];
        for (let x = 0; x < c[0]; x++) for (let y = 0; y < c[1]; y++) for (let z = 0; z < c[2]; z++) copies.push(transformMesh(inner, [1, 0, 0, 0, 1, 0, 0, 0, 1], [(x - (c[0] - 1) / 2) * s[0], (y - (c[1] - 1) / 2) * s[1], (z - (c[2] - 1) / 2) * s[2]]));
        return count(unionAll(copies, o));
      }
      case "polar": {
        const c = Math.round(clampN(node.count, 1, 64, 6)), ax = node.axis === "x" ? 0 : node.axis === "z" ? 2 : 1, copies = [];
        for (let k = 0; k < c; k++) copies.push(transformMesh(inner, axisMat(ax, (2 * Math.PI * k) / c)));
        return count(unionAll(copies, o));
      }
      default: return null;
    }
  }
  return null;
}

// ------------------------------------------------------------------ shading
/** Non-indexed arrays with crease-aware normals: faces meeting at more than `angle` degrees keep a hard edge (a cut stays crisp). */
export function creaseArrays(m, angle = 35) {
  // Angle-weighted vertex normals (each face counts by its corner angle there), smoothed only across faces within `angle`
  // of each other: independent of how a boolean happened to cut the surface into slivers, so curved walls shade evenly.
  const nT = m.i.length / 3, fn = new Float64Array(nT * 3), cw = new Float64Array(nT * 3), P = m.p;
  for (let t = 0; t < nT; t++) {
    const ia = 3 * m.i[3 * t], ib = 3 * m.i[3 * t + 1], ic = 3 * m.i[3 * t + 2];
    const ux = P[ib] - P[ia], uy = P[ib + 1] - P[ia + 1], uz = P[ib + 2] - P[ia + 2], vx = P[ic] - P[ia], vy = P[ic + 1] - P[ia + 1], vz = P[ic + 2] - P[ia + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    fn[3 * t] = x / l; fn[3 * t + 1] = y / l; fn[3 * t + 2] = z / l;
    const corner = (o, p1, p2) => { const ax = P[p1] - P[o], ay = P[p1 + 1] - P[o + 1], az = P[p1 + 2] - P[o + 2], bx = P[p2] - P[o], by = P[p2 + 1] - P[o + 1], bz = P[p2 + 2] - P[o + 2]; return Math.atan2(Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx), ax * bx + ay * by + az * bz); };
    cw[3 * t] = corner(ia, ib, ic); cw[3 * t + 1] = corner(ib, ic, ia); cw[3 * t + 2] = corner(ic, ia, ib);
  }
  const at = new Map();
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) { const v = m.i[3 * t + k]; (at.get(v) || at.set(v, []).get(v)).push(3 * t + k); }
  const cos = Math.cos(angle * D2R), positions = new Float32Array(nT * 9), normals = new Float32Array(nT * 9);
  for (let t = 0; t < nT; t++) for (let k = 0; k < 3; k++) {
    const v = m.i[3 * t + k];
    let x = 0, y = 0, z = 0;
    for (const c of at.get(v)) { const u = (c / 3) | 0; if (fn[3 * u] * fn[3 * t] + fn[3 * u + 1] * fn[3 * t + 1] + fn[3 * u + 2] * fn[3 * t + 2] >= cos) { x += fn[3 * u] * cw[c]; y += fn[3 * u + 1] * cw[c]; z += fn[3 * u + 2] * cw[c]; } }
    const l = Math.hypot(x, y, z), o = 9 * t + 3 * k;
    positions[o] = P[3 * v]; positions[o + 1] = P[3 * v + 1]; positions[o + 2] = P[3 * v + 2];
    if (l > 1e-12) { normals[o] = x / l; normals[o + 1] = y / l; normals[o + 2] = z / l; } else { normals[o] = fn[3 * t]; normals[o + 1] = fn[3 * t + 1]; normals[o + 2] = fn[3 * t + 2]; }
  }
  return { positions, normals };
}
