// Netra mesh kit: real polygon-mesh editing (not shader tricks). Indexed polygon meshes with semantic face tags, so sub-parts are
// addressable by NAME ("the top-front edge") and keep their names through every operation.
//
//   primitives   box, cylinder (quad-based, tagged: top bottom front back left right side)
//   loopcut      split every face crossing a plane, count times, evenly spaced
//   bevel        edge-selective: planar face offset, clustered corners, n segments with a rounded profile, corner patches
//   subdivide    Catmull-Clark with per-edge crease sharpness (semi-sharp, decaying per level)
//   extrude      selected faces out/in along their normals, optionally scaled (scale 0 = a point), inset = extrude 0 with scale < 1
//   selectors    { between:[tagA,tagB] } | { tag } | { angle:deg } | { all:true } for edges; { tag } | { normal:"+y" } for faces
//
// Pure JavaScript (no Three.js): unit-testable in Node, inlined into the sandboxed 3D engine.

const EPS = 1e-9;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l < EPS ? [0, 0, 0] : [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => add(mul(a, 1 - t), mul(b, t));
const num = (v, lo, hi, d) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const ek = (a, b) => (a < b ? a + "_" + b : b + "_" + a);

export const MESH_LIMITS = { maxFaces: 6000, maxOps: 12, maxLevels: 3 };

/** Newell normal of a polygon (indices into verts). */
function faceNormal(verts, f) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < f.length; i++) { const a = verts[f[i]], b = verts[f[(i + 1) % f.length]]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
  return norm([x, y, z]);
}
const centroid = (verts, f) => { let c = [0, 0, 0]; for (const i of f) c = add(c, verts[i]); return mul(c, 1 / f.length); };

// ------------------------------------------------------------------ primitives
export function boxMesh(w = 1, h = 1, d = 1) {
  const x = w / 2, y = h / 2, z = d / 2;
  const verts = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]];
  const F = (v, tag) => ({ v, tag });
  return { verts, faces: [F([4, 5, 6, 7], "front"), F([1, 0, 3, 2], "back"), F([5, 1, 2, 6], "right"), F([0, 4, 7, 3], "left"), F([7, 6, 2, 3], "top"), F([0, 1, 5, 4], "bottom")], creases: new Map() };
}
export function cylinderMesh(r = 0.5, h = 1, n = 16, rTop = r) {
  const verts = [], faces = [], seg = Math.max(3, Math.min(48, Math.round(n)));
  for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); verts.push([c * r, -h / 2, s * r]); }
  for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); verts.push([c * rTop, h / 2, s * rTop]); }
  for (let i = 0; i < seg; i++) { const j = (i + 1) % seg; faces.push({ v: [i, seg + i, seg + j, j], tag: "side" }); }
  faces.push({ v: Array.from({ length: seg }, (_, i) => 2 * seg - 1 - i), tag: "top" });
  faces.push({ v: Array.from({ length: seg }, (_, i) => i), tag: "bottom" });
  return { verts, faces: faces.map((f) => ({ v: f.v, tag: f.tag })), creases: new Map() };
}

/** Faces around an edge, edge list and per-edge tag pairs. */
function topology(m) {
  const edges = new Map();
  m.faces.forEach((f, fi) => { for (let i = 0; i < f.v.length; i++) { const a = f.v[i], b = f.v[(i + 1) % f.v.length], k = ek(a, b); let e = edges.get(k); if (!e) { e = { a: Math.min(a, b), b: Math.max(a, b), faces: [] }; edges.set(k, e); } e.faces.push({ fi, a, b }); } });
  return edges;
}

// ------------------------------------------------------------------ selection (sub-part addressing)
/** Edge keys matching a selector. Tags are the names; they survive every operation. */
export function selectEdges(m, sel) {
  const out = new Set();
  if (!sel || typeof sel !== "object") return out;
  const edges = topology(m);
  const tagOf = (e, k) => m.faces[e.faces[k]?.fi]?.tag;
  const norms = m.faces.map((f) => faceNormal(m.verts, f.v));
  for (const [k, e] of edges) {
    if (e.faces.length !== 2) { if (sel.boundary) out.add(k); continue; }
    const t1 = tagOf(e, 0), t2 = tagOf(e, 1);
    let ok = false;
    if (sel.all) ok = true;
    if (Array.isArray(sel.between) && sel.between.length === 2) ok = ok || (sel.between[0] === t1 && sel.between[1] === t2) || (sel.between[0] === t2 && sel.between[1] === t1);
    if (typeof sel.tag === "string") ok = ok || t1 === sel.tag || t2 === sel.tag;
    if (typeof sel.angle === "number") { const ang = (Math.acos(Math.max(-1, Math.min(1, dot(norms[e.faces[0].fi], norms[e.faces[1].fi])))) * 180) / Math.PI; ok = ok || ang >= sel.angle; }
    if (ok) out.add(k);
  }
  return out;
}
const AXIS = { "+x": [1, 0, 0], "-x": [-1, 0, 0], "+y": [0, 1, 0], "-y": [0, -1, 0], "+z": [0, 0, 1], "-z": [0, 0, -1] };
export function selectFaces(m, sel) {
  const out = [];
  if (!sel || typeof sel !== "object") return out;
  const want = typeof sel.normal === "string" ? AXIS[sel.normal] : Array.isArray(sel.normal) ? norm(sel.normal) : null;
  m.faces.forEach((f, i) => {
    let ok = !!sel.all;
    if (typeof sel.tag === "string" && f.tag === sel.tag) ok = true;
    if (Array.isArray(sel.tags) && sel.tags.includes(f.tag)) ok = true;
    if (want && dot(faceNormal(m.verts, f.v), want) > 1 - num(sel.tol, 0.001, 1, 0.15)) ok = true;
    if (ok) out.push(i);
  });
  return out;
}

// ------------------------------------------------------------------ loop cut (plane cut through the mesh)
export function loopCut(m, axis, at, count) {
  const ax = axis === "x" ? 0 : axis === "z" ? 2 : 1;
  let lo = Infinity, hi = -Infinity;
  for (const v of m.verts) { lo = Math.min(lo, v[ax]); hi = Math.max(hi, v[ax]); }
  const n = Math.max(1, Math.min(8, Math.round(count || 1)));
  const planes = n === 1 ? [lo + (hi - lo) * num(at, 0.02, 0.98, 0.5)] : Array.from({ length: n }, (_, i) => lo + ((hi - lo) * (i + 1)) / (n + 1));
  let cur = m;
  for (const p of planes) cur = cutPlane(cur, ax, p);
  return cur;
}
function cutPlane(m, ax, p) {
  const verts = m.verts.map((v) => v.slice()), cache = new Map(), faces = [];
  const side = (i) => { const d = verts[i][ax] - p; return Math.abs(d) < 1e-7 ? 0 : d > 0 ? 1 : -1; };
  const mid = (a, b) => { const k = ek(a, b); if (cache.has(k)) return cache.get(k); const A = verts[a], B = verts[b], t = (p - A[ax]) / (B[ax] - A[ax]); const v = lerp(A, B, t); v[ax] = p; verts.push(v); cache.set(k, verts.length - 1); return verts.length - 1; };
  for (const f of m.faces) {
    const s = f.v.map(side);
    const has = s.includes(1) && s.includes(-1);
    if (!has) { faces.push({ v: f.v.slice(), tag: f.tag }); continue; }
    // walk the polygon, inserting cut vertices on edges that cross; then split at the two cut points
    const ring = [];
    for (let i = 0; i < f.v.length; i++) { const a = f.v[i], b = f.v[(i + 1) % f.v.length], sa = s[i], sb = s[(i + 1) % f.v.length]; ring.push(a); if (sa * sb < 0) ring.push(mid(a, b)); }
    const cuts = ring.map((v, i) => (Math.abs(verts[v][ax] - p) < 1e-7 ? i : -1)).filter((i) => i >= 0);
    if (cuts.length !== 2) { faces.push({ v: ring, tag: f.tag }); continue; }
    const [i, j] = cuts;
    faces.push({ v: ring.slice(i, j + 1), tag: f.tag }, { v: [...ring.slice(j), ...ring.slice(0, i + 1)], tag: f.tag });
  }
  // neighbours of a split edge must also get the inserted vertex: rebuild faces that touch a cut edge but were not crossed
  const fixed = faces.map((f) => {
    const out = [];
    for (let i = 0; i < f.v.length; i++) { const a = f.v[i], b = f.v[(i + 1) % f.v.length]; out.push(a); const k = ek(a, b); if (cache.has(k) && verts.length > 0 && cache.get(k) !== a && cache.get(k) !== b && !f.v.includes(cache.get(k))) out.push(cache.get(k)); }
    return { v: out, tag: f.tag };
  });
  return { verts, faces: fixed, creases: new Map(m.creases) };
}

// ------------------------------------------------------------------ bevel (edge-selective, planar-face offset)
export function bevel(m, sel, width, segments = 1) {
  const selected = sel instanceof Set ? sel : selectEdges(m, sel);
  if (!selected.size) return m;
  const edges = topology(m);
  // widths are clamped so offsets never cross: at most 45% of the shortest selected edge
  let minLen = Infinity;
  for (const k of selected) { const e = edges.get(k); if (e) minLen = Math.min(minLen, len(sub(m.verts[e.a], m.verts[e.b]))); }
  const w = Math.max(1e-4, Math.min(width, minLen * 0.45));
  const seg = Math.max(1, Math.min(5, Math.round(segments || 1)));
  const norms = m.faces.map((f) => faceNormal(m.verts, f.v));
  const selAt = new Map(); // vertex -> selected edge keys with two faces
  for (const k of selected) { const e = edges.get(k); if (!e || e.faces.length !== 2) { selected.delete(k); continue; } for (const v of [e.a, e.b]) (selAt.get(v) ?? selAt.set(v, []).get(v)).push(k); }
  // where a face corner goes: the face's two edges at the corner, the selected ones shifted inward by w
  const cornerPos = m.faces.map((f, fi) => f.v.map((v, i) => {
    const n = f.v.length, p = f.v[(i + n - 1) % n], nx = f.v[(i + 1) % n];
    const s1 = selected.has(ek(p, v)), s2 = selected.has(ek(v, nx));
    if (!s1 && !s2) return m.verts[v].slice();
    const N = norms[fi], V = m.verts[v];
    const d1 = norm(sub(V, m.verts[p])), d2 = norm(sub(m.verts[nx], V));
    const in1 = cross(N, d1), in2 = cross(N, d2);
    const o1 = s1 ? w : 0, o2 = s2 ? w : 0;
    const cx = dot(in2, d1), cy = dot(in2, in1);
    const ty = o1, tx = Math.abs(cx) < 1e-6 ? 0 : (o2 - o1 * cy) / cx;
    return add(V, add(mul(d1, tx), mul(in1, ty)));
  }));
  const facesAt = new Map();
  m.faces.forEach((f, fi) => f.v.forEach((v, ci) => { (facesAt.get(v) ?? facesAt.set(v, []).get(v)).push([fi, ci]); }));
  const verts = [], cornerIdx = m.faces.map((f) => f.v.map(() => -1)), inserts = new Map(); // inserts: edgeKey -> [{v, near}]
  const push = (P) => { verts.push(P); return verts.length - 1; };
  for (const [v, list] of facesAt) {
    const ks = selAt.get(v) ?? [];
    if (ks.length === 1) {
      // the bevel ends here: the two faces beside the selected edge get their own corners, the rest keep the vertex, and the ends are capped
      const e = edges.get(ks[0]), fa = e.faces[0].fi, fb = e.faces[1].fi;
      const keep = push(m.verts[v].slice());
      for (const [fi, ci] of list) {
        if (fi === fa || fi === fb) {
          const id = push(cornerPos[fi][ci]); cornerIdx[fi][ci] = id;
          // the face across the unselected edge at this corner needs the new vertex inserted on that edge
          const f = m.faces[fi], n = f.v.length, p = f.v[(ci + n - 1) % n], nx = f.v[(ci + 1) % n];
          const other = selected.has(ek(p, v)) ? nx : p;
          const key = ek(v, other);
          (inserts.get(key) ?? inserts.set(key, []).get(key)).push({ v: id, from: v, other, owner: fi });
        } else cornerIdx[fi][ci] = keep;
      }
      continue;
    }
    // clusters: faces around a vertex joined through UNselected edges share one new vertex
    const parent = list.map((_, i) => i);
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const [fa, ca] = list[a], [fb, cb] = list[b];
      const A = m.faces[fa].v, B = m.faces[fb].v, na = A.length, nb = B.length;
      const xa = [A[(ca + 1) % na], A[(ca + na - 1) % na]], xb = [B[(cb + 1) % nb], B[(cb + nb - 1) % nb]];
      for (const x of xa) if (xb.includes(x) && !selected.has(ek(v, x))) parent[find(a)] = find(b);
    }
    const groups = new Map();
    list.forEach((c, i) => { const r = find(i); (groups.get(r) ?? groups.set(r, []).get(r)).push(c); });
    for (const members of groups.values()) {
      let P = [0, 0, 0]; for (const [fi, ci] of members) P = add(P, cornerPos[fi][ci]);
      const id = push(mul(P, 1 / members.length));
      for (const [fi, ci] of members) cornerIdx[fi][ci] = id;
    }
  }
  const faces = m.faces.map((f, fi) => {
    const ring = [];
    for (let i = 0; i < f.v.length; i++) {
      const a = f.v[i], b = f.v[(i + 1) % f.v.length];
      ring.push(cornerIdx[fi][i]);
      // vertices inserted on unselected edges by terminal bevel ends: only for faces that did not replace that corner themselves
      const list = inserts.get(ek(a, b));
      if (list) {
        const here = list.filter((x) => x.owner !== fi && cornerIdx[fi][i] !== x.v && cornerIdx[fi][(i + 1) % f.v.length] !== x.v);
        // order along the edge from a to b
        here.sort((x, y) => len(sub(verts[x.v], m.verts[a])) - len(sub(verts[y.v], m.verts[a])));
        for (const x of here) ring.push(x.v);
      }
    }
    return { v: ring, tag: f.tag };
  });
  const at = (fi, vtx) => cornerIdx[fi][m.faces[fi].v.indexOf(vtx)];
  const row = (vtx, A, B) => {
    const out = [A];
    const ctl = m.verts[vtx];
    for (let j = 1; j < seg; j++) { const t = j / seg; out.push(push(add(add(mul(verts[A], (1 - t) * (1 - t)), mul(ctl, 2 * t * (1 - t))), mul(verts[B], t * t)))); }
    out.push(B); return out;
  };
  const rows = new Map();
  for (const k of selected) {
    const e = edges.get(k), [f1, f2] = e.faces;
    const a = f1.a, b = f1.b;
    const ra = row(a, at(f1.fi, a), at(f2.fi, a)), rb = row(b, at(f1.fi, b), at(f2.fi, b));
    rows.set(k + ":" + a, ra); rows.set(k + ":" + b, rb);
    const tag = "bevel:" + [m.faces[f1.fi].tag, m.faces[f2.fi].tag].sort().join("|");
    for (let j = 0; j < seg; j++) faces.push({ v: [rb[j], ra[j], ra[j + 1], rb[j + 1]], tag });
  }
  for (const [v, list] of facesAt) {
    const ks = selAt.get(v) ?? [];
    const nrm = norm(list.reduce((acc, [fi]) => add(acc, norms[fi]), [0, 0, 0]));
    if (ks.length === 1) {
      // cap at the end of a bevel: the profile arc between the two new corners, closed through the vertex that stays
      const r = rows.get(ks[0] + ":" + v), keep = list.map(([fi, ci]) => cornerIdx[fi][ci]).find((id) => !r.includes(id));
      if (!r || keep === undefined) continue;
      const poly = [...r, keep];
      const pn = faceNormal(verts, poly);
      faces.push({ v: dot(pn, nrm) >= 0 ? poly : poly.reverse(), tag: "bevel-end" });
      continue;
    }
    if (ks.length < 2) continue;
    // corner patch: the rows around the vertex, in angular order, each oriented so it chains to the next
    const e0 = edges.get(ks[0]), ref = norm(sub(m.verts[e0.a === v ? e0.b : e0.a], m.verts[v]));
    const ang = (k) => { const e = edges.get(k), o = e.a === v ? e.b : e.a, d = norm(sub(m.verts[o], m.verts[v])); return Math.atan2(dot(nrm, cross(ref, d)), dot(ref, d)); };
    const sorted = ks.slice().sort((x, y) => ang(x) - ang(y)).map((k) => rows.get(k + ":" + v));
    const ring = [];
    if (sorted.length === 2) {
      // two beveled edges meet: their rows share both ends, so chain them head to tail
      const [r0, r1] = sorted, o1 = r1[0] === r0[r0.length - 1] ? r1 : r1.slice().reverse();
      ring.push(...r0.slice(0, -1), ...o1.slice(0, -1));
    } else for (let i = 0; i < sorted.length; i++) {
      let r = sorted[i];
      const nx = sorted[(i + 1) % sorted.length];
      const shared = [r[0], r[r.length - 1]].find((x) => x === nx[0] || x === nx[nx.length - 1]);
      if (shared === undefined) { ring.length = 0; break; }
      if (r[r.length - 1] !== shared) r = r.slice().reverse();
      ring.push(...r.slice(0, -1));
    }
    const uniq = [...new Set(ring)];
    if (uniq.length < 3) continue;
    const pn = faceNormal(verts, uniq);
    faces.push({ v: dot(pn, nrm) >= 0 ? uniq : uniq.reverse(), tag: "bevel-corner" });
  }
  return { verts, faces, creases: new Map() };
}

// ------------------------------------------------------------------ subdivision (Catmull-Clark with creases)
export function subdivide(m, levels = 1, creaseSel, sharpness = 2) {
  let cur = { verts: m.verts, faces: m.faces, creases: new Map(m.creases) };
  if (creaseSel) { const s = selectEdges(cur, creaseSel); for (const k of s) cur.creases.set(k, Math.max(cur.creases.get(k) || 0, sharpness)); }
  for (let L = 0; L < Math.max(0, Math.min(MESH_LIMITS.maxLevels, Math.round(levels))); L++) {
    if (cur.faces.reduce((n, f) => n + f.v.length, 0) > MESH_LIMITS.maxFaces) break;
    cur = catmullClark(cur);
  }
  return cur;
}
function catmullClark(m) {
  const edges = topology(m), V = m.verts, nV = V.length;
  const fp = m.faces.map((f) => centroid(V, f.v));
  const verts = V.map((v) => v.slice());
  const facePt = fp.map((p) => { verts.push(p); return verts.length - 1; });
  const sharp = (k) => (m.creases.get(k) || 0) > 0 || edges.get(k).faces.length < 2;
  const edgePt = new Map();
  for (const [k, e] of edges) {
    const mid = mul(add(V[e.a], V[e.b]), 0.5);
    let P;
    if (sharp(k)) P = mid;
    else P = mul(add(add(V[e.a], V[e.b]), add(fp[e.faces[0].fi], fp[e.faces[1].fi])), 0.25);
    verts.push(P); edgePt.set(k, verts.length - 1);
  }
  // updated original vertices
  const incEdges = new Map(), incFaces = new Map();
  for (const [k, e] of edges) { for (const v of [e.a, e.b]) (incEdges.get(v) ?? incEdges.set(v, []).get(v)).push(k); }
  m.faces.forEach((f, fi) => f.v.forEach((v) => (incFaces.get(v) ?? incFaces.set(v, []).get(v)).push(fi)));
  for (let v = 0; v < nV; v++) {
    const ie = incEdges.get(v) ?? [], iF = incFaces.get(v) ?? [], n = iF.length;
    if (!n) continue;
    const creased = ie.filter(sharp);
    const P = V[v];
    if (creased.length >= 3 || (n === 1 && creased.length >= 2 && false)) { verts[v] = P.slice(); continue; }
    if (creased.length === 2) {
      const o = creased.map((k) => { const e = edges.get(k); return V[e.a === v ? e.b : e.a]; });
      verts[v] = mul(add(mul(P, 6), add(o[0], o[1])), 1 / 8);
      continue;
    }
    let F = [0, 0, 0]; for (const fi of iF) F = add(F, fp[fi]); F = mul(F, 1 / n);
    let R = [0, 0, 0]; for (const k of ie) { const e = edges.get(k); R = add(R, mul(add(V[e.a], V[e.b]), 0.5)); } R = mul(R, 1 / Math.max(1, ie.length));
    verts[v] = mul(add(add(F, mul(R, 2)), mul(P, n - 3)), 1 / n);
  }
  const faces = [], creases = new Map();
  m.faces.forEach((f, fi) => {
    const n = f.v.length;
    for (let i = 0; i < n; i++) {
      const v = f.v[i], nx = f.v[(i + 1) % n], pv = f.v[(i + n - 1) % n];
      faces.push({ v: [v, edgePt.get(ek(v, nx)), facePt[fi], edgePt.get(ek(pv, v))], tag: f.tag });
    }
  });
  // crease sharpness carries to both halves of a split edge, one level weaker
  for (const [k, s] of m.creases) { const e = edges.get(k); if (!e || s <= 0) continue; const ep = edgePt.get(k), ns = Math.max(0, s - 1); if (ns > 0) { creases.set(ek(e.a, ep), ns); creases.set(ek(e.b, ep), ns); } }
  // a crease that has decayed to 0 is still a (soft) edge; edges on the boundary stay sharp via sharp()
  return { verts, faces, creases };
}

// ------------------------------------------------------------------ extrude / inset
export function extrude(m, faceSel, distance, scale = 1) {
  const sel = selectFaces(m, faceSel);
  if (!sel.length) return m;
  const verts = m.verts.map((v) => v.slice()), faces = [];
  const picked = new Set(sel);
  m.faces.forEach((f, fi) => { if (!picked.has(fi)) faces.push({ v: f.v.slice(), tag: f.tag }); });
  for (const fi of sel) {
    const f = m.faces[fi], N = faceNormal(m.verts, f.v), c = centroid(m.verts, f.v);
    if (scale === 0) {
      const tip = verts.push(add(c, mul(N, distance))) - 1;
      for (let i = 0; i < f.v.length; i++) faces.push({ v: [f.v[i], f.v[(i + 1) % f.v.length], tip], tag: "extrude:" + f.tag });
      continue;
    }
    const ring = f.v.map((vi) => { const P = m.verts[vi]; const Q = add(add(c, mul(sub(P, c), scale)), mul(N, distance)); verts.push(Q); return verts.length - 1; });
    faces.push({ v: ring, tag: f.tag });
    for (let i = 0; i < f.v.length; i++) { const j = (i + 1) % f.v.length; faces.push({ v: [f.v[i], f.v[j], ring[j], ring[i]], tag: "extrude:" + f.tag }); }
  }
  return { verts, faces, creases: new Map() };
}

// Transform each shared vertex once, even when two selected faces share an edge.
function moveFaces(m, sel, by, scale) {
  const ids = [...new Set(selectFaces(m, sel).flatMap(i => m.faces[i].v))];
  if (!ids.length) return m;
  const centre = centroid(m.verts, ids), verts = m.verts.slice();
  for (const i of ids) verts[i] = add(add(centre, mul(sub(verts[i], centre), scale)), by);
  return { ...m, verts };
}

// ------------------------------------------------------------------ the pipeline
/** Run a validated edit list on a base primitive: [{op:"loopcut",axis,at,count}, {op:"bevel",edges,width,segments}, {op:"subdivide",levels,crease,sharpness}, {op:"extrude",faces,distance,scale}, {op:"inset",faces,amount}]. */
export function buildMesh(base, edits) {
  const b = base || {};
  const s = Array.isArray(b.size) ? b.size : [];
  let m = b.prim === "cylinder"
    ? cylinderMesh(num(s[1], 0.001, 80, 0.5), num(s[2], 0.001, 80, 1), num(b.segments, 3, 48, 16), num(s[0], 0.001, 80, 0.5))
    : boxMesh(...[0, 1, 2].map(k => num(s[k], 0.001, 80, 1)));
  for (const e of (Array.isArray(edits) ? edits : []).slice(0, MESH_LIMITS.maxOps)) {
    if (!e || typeof e !== "object") continue;
    try {
      if (e.op === "transform") m = moveFaces(m, e.faces, e.by || [0,0,0], num(e.scale, 0.01, 10, 1));
      else if (e.op === "loopcut") m = loopCut(m, e.axis, e.at, e.count);
      else if (e.op === "bevel") m = bevel(m, e.edges, num(e.width, 0.001, 5, 0.05), e.segments);
      else if (e.op === "subdivide") m = subdivide(m, e.levels === undefined ? 1 : e.levels, e.crease, num(e.sharpness, 0.5, 6, 2));
      else if (e.op === "extrude") m = extrude(m, e.faces, num(e.distance, -20, 20, 0.2), num(e.scale, 0, 4, 1));
      else if (e.op === "inset") m = extrude(m, e.faces, 0, 1 - num(e.amount, 0.02, 0.95, 0.2));
    } catch (_) { /* a bad edit is skipped; the rest of the stack still applies */ }
    if (m.faces.length > MESH_LIMITS.maxFaces) break;
  }
  return m;
}

/** Triangulate with crease-angle smooth shading: arrays ready for a BufferGeometry (non-indexed, so hard edges stay hard). */
export function meshToArrays(m, smoothAngle = 35) {
  const normals = m.faces.map((f) => faceNormal(m.verts, f.v));
  const at = new Map();
  m.faces.forEach((f, fi) => f.v.forEach((v) => (at.get(v) ?? at.set(v, []).get(v)).push(fi)));
  const cos = Math.cos((smoothAngle * Math.PI) / 180);
  const pos = [], nor = [];
  m.faces.forEach((f, fi) => {
    const n = f.v.length, c = n > 4 ? centroid(m.verts, f.v) : null;
    const vn = (v) => { let s = [0, 0, 0]; for (const g of at.get(v)) if (dot(normals[g], normals[fi]) >= cos) s = add(s, normals[g]); const l = norm(s); return len(l) < 0.5 ? normals[fi] : l; };
    const emit = (a, b, cc, na, nb, nc) => { pos.push(...a, ...b, ...cc); nor.push(...na, ...nb, ...nc); };
    if (n > 4) { const nc = normals[fi]; for (let i = 0; i < n; i++) { const a = f.v[i], b = f.v[(i + 1) % n]; emit(m.verts[a], m.verts[b], c, vn(a), vn(b), nc); } }
    else if (n === 4) { const [a, b, cc, d] = f.v; emit(m.verts[a], m.verts[b], m.verts[cc], vn(a), vn(b), vn(cc)); emit(m.verts[a], m.verts[cc], m.verts[d], vn(a), vn(cc), vn(d)); }
    else if (n === 3) { const [a, b, cc] = f.v; emit(m.verts[a], m.verts[b], m.verts[cc], vn(a), vn(b), vn(cc)); }
  });
  return { positions: new Float32Array(pos), normals: new Float32Array(nor) };
}

/** Validate an untrusted edit list (a model wrote it). */
export function sanitizeEdits(list) {
  const out = [];
  const selE = (s) => { if (!s || typeof s !== "object") return undefined; const r = {}; if (s.all === true) r.all = true; if (Array.isArray(s.between) && s.between.length === 2) r.between = s.between.map((x) => String(x).slice(0, 24)); if (typeof s.tag === "string") r.tag = s.tag.slice(0, 24); if (typeof s.angle === "number") r.angle = num(s.angle, 1, 179, 30); if (s.boundary === true) r.boundary = true; return Object.keys(r).length ? r : undefined; };
  const selF = (s) => { if (!s || typeof s !== "object") return undefined; const r = {}; if (s.all === true) r.all = true; if (typeof s.tag === "string") r.tag = s.tag.slice(0, 24); if (Array.isArray(s.tags)) r.tags = s.tags.slice(0, 8).map((x) => String(x).slice(0, 24)); if (typeof s.normal === "string" && AXIS[s.normal]) r.normal = s.normal; else if (Array.isArray(s.normal) && s.normal.length === 3) r.normal = s.normal.map((x) => num(x, -1, 1, 0)); if (typeof s.tol === "number") r.tol = num(s.tol, 0.001, 1, 0.15); return Object.keys(r).length ? r : undefined; };
  for (const e of (Array.isArray(list) ? list : []).slice(0, MESH_LIMITS.maxOps)) {
    if (!e || typeof e !== "object") continue;
    if (e.op === "transform") {
      const faces = selF(e.faces);
      if (faces) out.push({op:"transform", faces, by: [0,1,2].map(k=>num(e.by?.[k],-40,40,0)), scale:num(e.scale,0.01,10,1)});
    }
    else if (e.op === "loopcut") out.push({ op: "loopcut", axis: ["x", "y", "z"].includes(e.axis) ? e.axis : "y", at: num(e.at, 0.02, 0.98, 0.5), count: Math.round(num(e.count, 1, 8, 1)) });
    else if (e.op === "bevel") { const edges = selE(e.edges); if (edges) out.push({ op: "bevel", edges, width: num(e.width, 0.001, 5, 0.05), segments: Math.round(num(e.segments, 1, 5, 1)) }); }
    else if (e.op === "subdivide") { const o = { op: "subdivide", levels: Math.round(num(e.levels, 1, MESH_LIMITS.maxLevels, 1)) }; const c = selE(e.crease); if (c) { o.crease = c; o.sharpness = num(e.sharpness, 0.5, 6, 2); } out.push(o); }
    else if (e.op === "extrude") { const faces = selF(e.faces); if (faces) out.push({ op: "extrude", faces, distance: num(e.distance, -20, 20, 0.2), scale: num(e.scale, 0, 4, 1) }); }
    else if (e.op === "inset") { const faces = selF(e.faces); if (faces) out.push({ op: "inset", faces, amount: num(e.amount, 0.02, 0.95, 0.2) }); }
  }
  return out;
}
