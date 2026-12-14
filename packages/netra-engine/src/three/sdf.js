// Netra SDF modeling kernel: a compact JSON graph (primitives, booleans, blends, modifiers) compiled to a signed-distance function,
// then meshed with Naive Surface Nets into smooth, watertight geometry. Pure JavaScript (no Three.js) so it is unit-testable in Node and
// inlined into the sandboxed 3D engine. The model writes the GRAPH; this code does the geometry, deterministically.
//
// A node is { prim: "...", ... } | { op: "...", of: [...] , ... } | { mod: "...", of: node, ... }.
// Distances: negative inside, positive outside (exact for most primitives, approximate under twist/bend/displace: fine for modelling).

const D2R = Math.PI / 180;
const clampN = (v, lo, hi, d) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const vec3 = (a, d) => [clampN(a && a[0], -1e3, 1e3, d[0]), clampN(a && a[1], -1e3, 1e3, d[1]), clampN(a && a[2], -1e3, 1e3, d[2])];

// ---- smooth min / max (polynomial; k is the blend radius in distance units)
const smin = (a, b, k) => { if (k <= 1e-9) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);

// ---- hash noise for displacement (value noise, 3 octaves): deterministic, seedable
function hash3(x, y, z, s) { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(hash3(xi, yi, zi, s), hash3(xi + 1, yi, zi, s), u), L(hash3(xi, yi + 1, zi, s), hash3(xi + 1, yi + 1, zi, s), u), v),
           L(L(hash3(xi, yi, zi + 1, s), hash3(xi + 1, yi, zi + 1, s), u), L(hash3(xi, yi + 1, zi + 1, s), hash3(xi + 1, yi + 1, zi + 1, s), u), v), w) * 2 - 1;
}
const fbm = (x, y, z, s) => vnoise(x, y, z, s) * 0.57 + vnoise(x * 2, y * 2, z * 2, s + 7) * 0.29 + vnoise(x * 4, y * 4, z * 4, s + 13) * 0.14;

// ---- primitives (centered at the origin, y up)
const PRIMS = {
  sphere: (n) => { const r = clampN(n.r, 0.001, 200, 0.5); return (x, y, z) => Math.hypot(x, y, z) - r; },
  ellipsoid: (n) => { const r = vec3(n.radii || n.size, [0.5, 0.5, 0.5]).map((v) => Math.max(v, 0.001)); return (x, y, z) => { const k0 = Math.hypot(x / r[0], y / r[1], z / r[2]); const k1 = Math.hypot(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2])); return k1 < 1e-9 ? -Math.min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1; }; },
  // size = full extents; round shrinks the box and re-inflates it, so the outer size stays the same and the edges become blunt.
  box: (n) => { const s = vec3(n.size, [1, 1, 1]), rr = clampN(n.round, 0, Math.min(s[0], s[1], s[2]) / 2, 0); const h = [s[0] / 2 - rr, s[1] / 2 - rr, s[2] / 2 - rr]; return (x, y, z) => { const qx = Math.abs(x) - h[0], qy = Math.abs(y) - h[1], qz = Math.abs(z) - h[2]; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - rr; }; },
  cylinder: (n) => { const r = clampN(n.r, 0.001, 200, 0.4), hh = clampN(n.h, 0.001, 400, 1) / 2, rr = clampN(n.round, 0, Math.min(r, hh), 0); return (x, y, z) => { const dx = Math.hypot(x, z) - (r - rr), dy = Math.abs(y) - (hh - rr); return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - rr; }; },
  // segment: a round cone between two points with radii r1 and r2: a capsule when equal, a pointed spike when r2 is tiny, a blunt tip when large.
  segment: (n) => {
    const a = vec3(n.a, [0, -0.5, 0]), b = vec3(n.b, [0, 0.5, 0]), r1 = clampN(n.r1 === undefined ? n.r : n.r1, 0.0005, 100, 0.2), r2 = clampN(n.r2 === undefined ? n.r : n.r2, 0.0005, 100, 0.2);
    const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = Math.max(ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2], 1e-9), rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
    return (x, y, z) => {
      const px = x - a[0], py = y - a[1], pz = z - a[2], yy = px * ba[0] + py * ba[1] + pz * ba[2], zz = yy - l2;
      const qx = px * l2 - ba[0] * yy, qy = py * l2 - ba[1] * yy, qz = pz * l2 - ba[2] * yy, x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * l2, z2 = zz * zz * l2;
      const k = Math.sign(rr) * rr * rr * x2;
      if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
      if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
      return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - r1;
    };
  },
  capsule: (n) => { const r = clampN(n.r, 0.001, 100, 0.25), h = clampN(n.h, 0, 400, 1); return PRIMS.segment({ a: [0, -h / 2, 0], b: [0, h / 2, 0], r }); },
  // cone: tip at +h/2 (pointed), base radius r at -h/2; `tip` > 0 blunts the point into a rounded cap of that radius.
  cone: (n) => { const r = clampN(n.r, 0.001, 100, 0.5), h = clampN(n.h, 0.001, 400, 1), t = clampN(n.tip, 0.0005, r, 0.0005), f = PRIMS.segment({ a: [0, -h / 2, 0], b: [0, h / 2 - t, 0], r1: r, r2: t }); return (x, y, z) => Math.max(f(x, y, z), -y - h / 2); }, // flat base, pointed (or blunt) apex
  torus: (n) => { const R = clampN(n.R, 0.001, 100, 0.5), r = clampN(n.r, 0.001, 100, 0.15); return (x, y, z) => Math.hypot(Math.hypot(x, z) - R, y) - r; },
  plane: (n) => { const nn = vec3(n.n, [0, 1, 0]); const l = Math.hypot(nn[0], nn[1], nn[2]) || 1; const o = clampN(n.d, -1e3, 1e3, 0); return (x, y, z) => (x * nn[0] + y * nn[1] + z * nn[2]) / l - o; },
  // octahedron: two pointed pyramids base to base (a diamond); s = half-diagonal
  octahedron: (n) => { const s = clampN(n.s, 0.001, 100, 0.6); return (x, y, z) => (Math.abs(x) + Math.abs(y) + Math.abs(z) - s) * 0.57735027; },
  // pyramid: square base w, height h, apex up
  pyramid: (n) => { const w = clampN(n.w, 0.001, 100, 1), h = clampN(n.h, 0.001, 100, 1); const m2 = h * h + 0.25 * w * w; return (x0, y0, z0) => { const y = y0 + h / 2; let px = Math.abs(x0), pz = Math.abs(z0); if (pz > px) { const t = px; px = pz; pz = t; } px -= w / 2; pz -= w / 2; const qx = pz, qy = h * y - 0.5 * w * px, qz = h * px + 0.5 * w * y; const s = Math.max(-qx, 0), t = Math.min(Math.max((qy - 0.5 * w * pz) / (m2 + 0.25 * w * w), 0), 1); const a = m2 * (qx + s) * (qx + s) + qy * qy, b = m2 * (qx + 0.5 * t) * (qx + 0.5 * t) + (qy - m2 * t) * (qy - m2 * t); const d2 = Math.min(qy, -qx * m2 - qy * 0.5) > 0 ? 0 : Math.min(a, b); return Math.sqrt((d2 + qz * qz) / m2) * Math.sign(Math.max(qz, -y)); }; },
};

// Rotation matrix (row-major, 9) for three.js' default Euler order XYZ, so a part's `rot` and an SDF `rotate` mean exactly the same thing.
const rotMat = (deg) => { const x = deg[0] * D2R, y = deg[1] * D2R, z = deg[2] * D2R; const a = Math.cos(x), b = Math.sin(x), c = Math.cos(y), d = Math.sin(y), e = Math.cos(z), f = Math.sin(z); const ae = a * e, af = a * f, be = b * e, bf = b * f;
  return [c * e, -c * f, d, af + be * d, ae - bf * d, -b * c, bf - ae * d, be + af * d, a * c]; };
const quatMat = (q) => { const [x, y, z, w] = q, x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  return [1 - (yy + zz), xy - wz, xz + wy, xy + wz, 1 - (xx + zz), yz - wx, xz - wy, yz + wx, 1 - (xx + yy)]; };

export const SDF_LIMITS = { maxNodes: 96, maxDepth: 14, maxRes: 110, minRes: 12 };

/** Compile a (validated) node to f(x, y, z) -> distance. Unknown nodes compile to "far away" (empty) rather than throwing. */
export function compileSdf(node, depth = 0) {
  const far = () => 1e3;
  if (!node || typeof node !== "object" || depth > SDF_LIMITS.maxDepth) return far;
  if (node.prim) { const p = PRIMS[node.prim]; return p ? p(node) : far; }
  const kids = () => (Array.isArray(node.of) ? node.of : node.of ? [node.of] : []).slice(0, 24).map((c) => compileSdf(c, depth + 1));
  if (node.op) {
    const fs = kids(); if (!fs.length) return far;
    const k = clampN(node.k, 0, 20, 0);
    const op = String(node.op);
    if (op === "union" || op === "add") return fs.length === 1 ? fs[0] : (x, y, z) => { let d = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) d = Math.min(d, fs[i](x, y, z)); return d; };
    if (op === "smooth-union" || op === "blend" || op === "blob") { const kk = k || 0.25; return (x, y, z) => { let d = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) d = smin(d, fs[i](x, y, z), kk); return d; }; }
    if (op === "subtract" || op === "difference" || op === "cut") return (x, y, z) => { let d = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) d = Math.max(d, -fs[i](x, y, z)); return d; };
    if (op === "smooth-subtract") { const kk = k || 0.15; return (x, y, z) => { let d = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) d = smax(d, -fs[i](x, y, z), kk); return d; }; }
    if (op === "intersect" || op === "common") return (x, y, z) => { let d = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) d = Math.max(d, fs[i](x, y, z)); return d; };
    if (op === "smooth-intersect") { const kk = k || 0.15; return (x, y, z) => { let d = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) d = smax(d, fs[i](x, y, z), kk); return d; }; }
    if (op === "morph") { const t = clampN(node.t, 0, 1, 0.5); return fs.length < 2 ? fs[0] : (x, y, z) => fs[0](x, y, z) * (1 - t) + fs[1](x, y, z) * t; }
    return fs[0];
  }
  if (node.mod) {
    const fs = kids(); if (!fs.length) return far;
    const f = fs[0], m = String(node.mod);
    switch (m) {
      case "translate": { const t = vec3(node.by, [0, 0, 0]); return (x, y, z) => f(x - t[0], y - t[1], z - t[2]); }
      case "rotate": { const R = Array.isArray(node.quat) && node.quat.length === 4 ? quatMat(node.quat) : rotMat(vec3(node.deg, [0, 0, 0])); return (x, y, z) => f(R[0] * x + R[3] * y + R[6] * z, R[1] * x + R[4] * y + R[7] * z, R[2] * x + R[5] * y + R[8] * z); }
      case "scale": { const s = vec3(node.by === undefined ? [1, 1, 1] : Array.isArray(node.by) ? node.by : [node.by, node.by, node.by], [1, 1, 1]).map((v) => Math.max(Math.abs(v), 0.001) * (v < 0 ? -1 : 1)); const mn = Math.min(Math.abs(s[0]), Math.abs(s[1]), Math.abs(s[2])); return (x, y, z) => f(x / s[0], y / s[1], z / s[2]) * mn; }
      case "mirror": { const ax = node.axis === "y" ? 1 : node.axis === "z" ? 2 : 0; return (x, y, z) => (ax === 0 ? f(Math.abs(x), y, z) : ax === 1 ? f(x, Math.abs(y), z) : f(x, y, Math.abs(z))); }
      case "offset": case "round": case "inflate": { const r = clampN(node.r, -50, 50, 0.05); return (x, y, z) => f(x, y, z) - r; }
      case "shell": case "hollow": case "onion": { const t = clampN(node.t === undefined ? node.thickness : node.t, 0.0005, 50, 0.05); return (x, y, z) => Math.abs(f(x, y, z) + t / 2) - t / 2; } // wall of thickness t, inside the original surface
      case "twist": { const k = clampN(node.k, -20, 20, 1); return (x, y, z) => { const c = Math.cos(k * y), s = Math.sin(k * y); return f(c * x - s * z, y, s * x + c * z); }; }
      case "bend": { const k = clampN(node.k, -20, 20, 0.5); return (x, y, z) => { const c = Math.cos(k * x), s = Math.sin(k * x); return f(c * x - s * y, s * x + c * y, z); }; }
      // taper along y: scale of the cross-section goes from `from` (at y = -h/2) to `to` (at y = +h/2): to < from points it, to > from flares it
      case "taper": { const a = clampN(node.from, 0.01, 20, 1), b = clampN(node.to, 0.01, 20, 0.3), h = clampN(node.h, 0.01, 400, 1); return (x, y, z) => { const t = Math.min(1, Math.max(0, y / h + 0.5)), s = a + (b - a) * t; return f(x / s, y, z / s) * Math.min(1, s); }; }
      case "displace": { const amp = clampN(node.amp, 0, 3, 0.08), fr = clampN(node.freq, 0.05, 30, 3), seed = Math.round(clampN(node.seed, 0, 9999, 1)); return (x, y, z) => f(x, y, z) + fbm(x * fr, y * fr, z * fr, seed) * amp; }
      case "repeat": { const s = vec3(node.spacing, [1, 0, 0]), n = [Math.round(clampN(node.count && node.count[0], 1, 12, 3)), Math.round(clampN(node.count && node.count[1], 1, 12, 1)), Math.round(clampN(node.count && node.count[2], 1, 12, 1))]; const q = (v, sp, c) => (sp <= 1e-6 ? v : v - sp * Math.min(Math.max(Math.round(v / sp), -(c - 1) / 2), (c - 1) / 2)); return (x, y, z) => f(q(x, s[0], n[0]), q(y, s[1], n[1]), q(z, s[2], n[2])); }
      case "polar": { const c = Math.round(clampN(node.count, 1, 64, 6)), ax = node.axis === "x" ? 0 : node.axis === "z" ? 2 : 1, sec = (2 * Math.PI) / c; return (x, y, z) => { const u = ax === 0 ? y : ax === 1 ? x : x, v = ax === 0 ? z : ax === 1 ? z : y; const ang = Math.atan2(v, u), r = Math.hypot(u, v); const a2 = ((((ang + sec / 2) % sec) + sec) % sec) - sec / 2; const nu = r * Math.cos(a2), nv = r * Math.sin(a2); return ax === 0 ? f(x, nu, nv) : ax === 1 ? f(nu, y, nv) : f(nu, nv, z); }; }
      default: return f;
    }
  }
  return far;
}

/** The fields each primitive reads ("n" a number, "v" an [x,y,z]); anything else on a primitive is not honoured, and is reported. */
export const PRIM_FIELDS = {
  sphere: { r: "n" }, ellipsoid: { radii: "v", size: "v" }, box: { size: "v", round: "n" }, cylinder: { r: "n", h: "n", round: "n" },
  segment: { a: "v", b: "v", r: "n", r1: "n", r2: "n" }, capsule: { r: "n", h: "n" }, cone: { r: "n", h: "n", tip: "n" }, torus: { R: "n", r: "n" },
  plane: { n: "v", d: "n" }, octahedron: { s: "n" }, pyramid: { w: "n", h: "n" },
};
/** What sets a primitive's size: each entry lists the fields that can give it. Missing, the primitive's built-in default is drawn (reported). */
const PRIM_SIZE = {
  sphere: [["r"]], ellipsoid: [["radii", "size"]], box: [["size"]], cylinder: [["r"], ["h"]], segment: [["a"], ["b"], ["r", "r1"]], capsule: [["r"], ["h"]],
  cone: [["r"], ["h"]], torus: [["R"], ["r"]], plane: [], octahedron: [["s"]], pyramid: [["w"], ["h"]],
};
const SDF_OPS = ["union", "add", "smooth-union", "blend", "blob", "subtract", "difference", "cut", "smooth-subtract", "intersect", "common", "smooth-intersect", "morph"];
const SDF_MODS = ["translate", "rotate", "scale", "mirror", "offset", "round", "inflate", "shell", "hollow", "onion", "twist", "bend", "taper", "displace", "repeat", "polar"];
const OP_FIELDS = ["op", "of", "k", "t"];
const MOD_FIELDS = ["mod", "of", "by", "deg", "quat", "spacing", "count", "r", "t", "thickness", "k", "from", "to", "h", "amp", "freq", "seed", "axis"];
const WRAP = 'a modifier wraps the node it changes: {"mod":"translate","by":[x,y,z],"of":{...}}';

/**
 * Validate and bound an untrusted node tree (a model wrote it). Returns a clean tree or null. Counts nodes against a budget.
 * `notes`, when given, receives one line for everything written that is not honoured exactly: an unknown or mistyped field, a missing
 * size (the primitive's default is drawn), a clamped value, a dropped child, an exceeded limit.
 */
export function sanitizeSdf(node, budget = { n: 0 }, depth = 0, notes = null) {
  const say = (m) => { if (notes && notes.length < 24) notes.push(m); };
  if (!node || typeof node !== "object" || Array.isArray(node)) { say(`a node must be an object like {"prim":"sphere","r":1}, not ${JSON.stringify(node)?.slice(0, 40)}`); return null; }
  if (depth > SDF_LIMITS.maxDepth) { say(`the tree is deeper than ${SDF_LIMITS.maxDepth} levels: the deeper nodes were dropped`); return null; }
  if (++budget.n > SDF_LIMITS.maxNodes) { if (budget.n === SDF_LIMITS.maxNodes + 1) say(`the tree has more than ${SDF_LIMITS.maxNodes} nodes: the rest were dropped`); return null; }
  const what = typeof node.prim === "string" ? node.prim : typeof node.op === "string" ? node.op : typeof node.mod === "string" ? node.mod : "node";
  const num = (v, lo, hi, k) => {
    if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
    const c = Math.min(hi, Math.max(lo, v));
    if (c !== v && k) say(`${what}: "${k}" ${v} is out of range, ${c} was used`);
    return c;
  };
  const v3 = (a, lo = -1e3, hi = 1e3, k) => (Array.isArray(a) && a.length >= 2 ? [num(a[0], lo, hi, k) ?? 0, num(a[1], lo, hi, k) ?? 0, num(a[2], lo, hi, k) ?? 0] : undefined);
  // a field the node does not read; when its value holds nodes (objects), say how nodes nest
  const nested = (v) => (Array.isArray(v) ? v.some((x) => x && typeof x === "object") : !!v && typeof v === "object");
  const extra = (allowed, kinds = {}) => { for (const k of Object.keys(node)) if (!allowed.includes(k)) say(`${what}: "${k}" is not one of its fields (${allowed.filter((f) => f !== "of" && f !== "prim" && f !== "op" && f !== "mod").map((f) => (kinds[f] ? `${f} ${kinds[f] === "n" ? "number" : "[x,y,z]"}` : f)).join(", ") || "none"})${nested(node[k]) ? `; ${WRAP}` : ""}, so it was ignored`); };
  const out = {};
  if (typeof node.prim === "string") {
    const fields = PRIM_FIELDS[node.prim];
    if (!PRIMS[node.prim] || !fields) { say(`unknown primitive "${node.prim}" (primitives: ${Object.keys(PRIM_FIELDS).join(", ")})`); return null; }
    out.prim = node.prim;
    for (const [k, kind] of Object.entries(fields)) {
      if (node[k] === undefined) continue;
      const v = kind === "n" ? num(node[k], -1e3, 1e3, k) : v3(node[k], -1e3, 1e3, k);
      if (v === undefined) say(`${node.prim}: "${k}" must be ${kind === "n" ? "a number" : "[x,y,z]"}, not ${JSON.stringify(node[k]).slice(0, 40)}, so it was ignored`);
      else out[k] = v;
    }
    extra(["prim", ...Object.keys(fields)], fields);
    for (const alts of PRIM_SIZE[node.prim] ?? []) if (alts.every((k) => out[k] === undefined)) say(`${node.prim}: no ${alts.map((k) => `"${k}"`).join(" or ")}, so its default was drawn`);
    return out;
  }
  const given = Array.isArray(node.of) ? node.of : node.of ? [node.of] : [];
  if (given.length > 24) say(`${what}: ${given.length} nodes in "of", only the first 24 were kept`);
  const kids = given.slice(0, 24).map((c) => sanitizeSdf(c, budget, depth + 1, notes)).filter(Boolean);
  if (typeof node.op === "string" && !SDF_OPS.includes(node.op)) { say(`unknown sdf op "${node.op}" (ops: ${SDF_OPS.join(", ")})`); return null; }
  if (typeof node.op !== "string" && typeof node.mod === "string" && !SDF_MODS.includes(node.mod)) { say(`unknown sdf modifier "${node.mod}" (modifiers: ${SDF_MODS.join(", ")})`); return null; }
  if (typeof node.op !== "string" && typeof node.mod !== "string") { say(`a node needs "prim", "op" or "mod" (got ${Object.keys(node).slice(0, 6).join(", ") || "nothing"})`); return null; }
  if (!kids.length) { say(`${what}: nothing valid in "of"`); return null; }
  if (typeof node.op === "string") {
    extra(OP_FIELDS);
    out.op = node.op; out.of = kids;
    const k = num(node.k, 0, 20, "k"); if (k !== undefined) out.k = k;
    const t = num(node.t, 0, 1, "t"); if (t !== undefined) out.t = t;
    for (const f of ["k", "t"]) if (node[f] !== undefined && out[f] === undefined) say(`${node.op}: "${f}" must be a number, so it was ignored`);
    return out;
  }
  if (typeof node.mod === "string") {
    extra(MOD_FIELDS);
    if (kids.length > 1) say(`${node.mod}: a modifier changes one node, so only the first of ${kids.length} in "of" was kept (wrap several in {"op":"union","of":[...]})`);
    out.mod = node.mod; out.of = kids.slice(0, 1);
    const by = Array.isArray(node.by) ? v3(node.by) : num(node.by, -1e3, 1e3); if (by !== undefined) out.by = by;
    const deg = v3(node.deg, -3600, 3600); if (deg) out.deg = deg;
    if (Array.isArray(node.quat) && node.quat.length === 4 && node.quat.every((v) => Number.isFinite(v))) { const l = Math.hypot(...node.quat) || 1; out.quat = node.quat.map((v) => v / l); }
    const sp = v3(node.spacing, -100, 100); if (sp) out.spacing = sp;
    if (Array.isArray(node.count)) out.count = [num(node.count[0], 1, 12) ?? 1, num(node.count[1], 1, 12) ?? 1, num(node.count[2], 1, 12) ?? 1]; else { const c = num(node.count, 1, 64); if (c !== undefined) out.count = c; }
    for (const k of ["r", "t", "thickness", "k", "from", "to", "h", "amp", "freq", "seed"]) { const v = num(node[k], -1e3, 1e3, k); if (v !== undefined) out[k] = v; }
    if (node.axis === "x" || node.axis === "y" || node.axis === "z") out.axis = node.axis;
    for (const k of MOD_FIELDS) if (k !== "mod" && k !== "of" && node[k] !== undefined && out[k] === undefined) say(`${node.mod}: "${k}" ${JSON.stringify(node[k]).slice(0, 40)} is not a valid value, so it was ignored`);
    return out;
  }
  return null;
}

/**
 * Analytic bounds: a conservative axis-aligned box [[min],[max]] for a node, from first principles (each primitive's extent, each
 * transform applied to the box corners, unions grow, intersections shrink, offsets and noise pad). No sampling, so it is exact for
 * placed primitives and cheap enough to call anywhere (measuring a part, aiming the mesher, framing a camera). Null = unbounded
 * (a lone half-space); such children are ignored by an intersection, which is what bounds them.
 */
export function sdfAabb(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > SDF_LIMITS.maxDepth) return null;
  const box = (lo, hi) => [lo, hi];
  const sym = (x, y, z) => box([-x, -y, -z], [x, y, z]);
  const grow = (b, r) => (b && r > 0 ? box(b[0].map((v) => v - r), b[1].map((v) => v + r)) : b);
  const corners = (b) => { const out = []; for (let i = 0; i < 8; i++) out.push([i & 1 ? b[1][0] : b[0][0], i & 2 ? b[1][1] : b[0][1], i & 4 ? b[1][2] : b[0][2]]); return out; };
  const fromPts = (pts) => box([0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))), [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))));
  if (node.prim) {
    const n = node;
    switch (n.prim) {
      case "sphere": { const r = clampN(n.r, 0.001, 200, 0.5); return sym(r, r, r); }
      case "ellipsoid": { const r = vec3(n.radii || n.size, [0.5, 0.5, 0.5]).map((v) => Math.max(v, 0.001)); return sym(r[0], r[1], r[2]); }
      case "box": { const z = vec3(n.size, [1, 1, 1]); return sym(z[0] / 2, z[1] / 2, z[2] / 2); }
      case "cylinder": { const r = clampN(n.r, 0.001, 200, 0.4), h = clampN(n.h, 0.001, 400, 1) / 2; return sym(r, h, r); }
      case "segment": { const a = vec3(n.a, [0, -0.5, 0]), b = vec3(n.b, [0, 0.5, 0]), r1 = clampN(n.r1 === undefined ? n.r : n.r1, 0.0005, 100, 0.2), r2 = clampN(n.r2 === undefined ? n.r : n.r2, 0.0005, 100, 0.2); return box([0, 1, 2].map((k) => Math.min(a[k] - r1, b[k] - r2)), [0, 1, 2].map((k) => Math.max(a[k] + r1, b[k] + r2))); }
      case "capsule": { const r = clampN(n.r, 0.001, 100, 0.25), h = clampN(n.h, 0, 400, 1); return sym(r, h / 2 + r, r); }
      case "cone": { const r = clampN(n.r, 0.001, 100, 0.5), h = clampN(n.h, 0.001, 400, 1); return sym(r, h / 2, r); }
      case "torus": { const R = clampN(n.R, 0.001, 100, 0.5), r = clampN(n.r, 0.001, 100, 0.15); return sym(R + r, r, R + r); }
      case "octahedron": { const z = clampN(n.s, 0.001, 100, 0.6); return sym(z, z, z); }
      case "pyramid": { const w = clampN(n.w, 0.001, 100, 1), h = clampN(n.h, 0.001, 100, 1); return sym(w / 2, h / 2, w / 2); }
      default: return null; // plane: a half-space
    }
  }
  const kids = (Array.isArray(node.of) ? node.of : node.of ? [node.of] : []).slice(0, 24).map((c) => sdfAabb(c, depth + 1));
  if (node.op) {
    const op = String(node.op), k = clampN(node.k, 0, 20, 0);
    if (/^(union|add|smooth-union|blend|blob|morph)$/.test(op)) {
      if (kids.some((b) => !b)) return null;
      const b = box([0, 1, 2].map((i) => Math.min(...kids.map((c) => c[0][i]))), [0, 1, 2].map((i) => Math.max(...kids.map((c) => c[1][i]))));
      return /^(smooth-union|blend|blob)$/.test(op) ? grow(b, (k || 0.25) / 4) : b;
    }
    if (/^(subtract|difference|cut|smooth-subtract)$/.test(op)) return kids[0] || null;
    if (/^(intersect|common|smooth-intersect)$/.test(op)) {
      const bounded = kids.filter(Boolean); if (!bounded.length) return null;
      const lo = [0, 1, 2].map((i) => Math.max(...bounded.map((c) => c[0][i]))), hi = [0, 1, 2].map((i) => Math.min(...bounded.map((c) => c[1][i])));
      // an axis-aligned half-space (a plane child) also clips its axis
      kids.forEach((c, j) => { const pn = !c && node.of[j] && node.of[j].prim === "plane" ? node.of[j] : null; if (!pn) return; const nn = vec3(pn.n, [0, 1, 0]), l = Math.hypot(...nn) || 1, d = clampN(pn.d, -1e3, 1e3, 0); for (let i = 0; i < 3; i++) { const o = [0, 1, 2].filter((x) => x !== i); if (Math.abs(nn[o[0]]) < 1e-9 && Math.abs(nn[o[1]]) < 1e-9) { if (nn[i] > 0) hi[i] = Math.min(hi[i], (d * l) / nn[i]); else lo[i] = Math.max(lo[i], (d * l) / nn[i]); } } });
      return lo.every((v, i) => v <= hi[i]) ? box(lo, hi) : box(lo, lo);
    }
    return kids[0] || null;
  }
  if (node.mod) {
    const b = kids[0]; if (!b) return null;
    switch (String(node.mod)) {
      case "translate": { const t = vec3(node.by, [0, 0, 0]); return box(b[0].map((v, i) => v + t[i]), b[1].map((v, i) => v + t[i])); }
      case "rotate": { const R = Array.isArray(node.quat) && node.quat.length === 4 ? quatMat(node.quat) : rotMat(vec3(node.deg, [0, 0, 0])); return fromPts(corners(b).map(([x, y, z]) => [R[0] * x + R[1] * y + R[2] * z, R[3] * x + R[4] * y + R[5] * z, R[6] * x + R[7] * y + R[8] * z])); }
      case "scale": { const sc = Array.isArray(node.by) ? vec3(node.by, [1, 1, 1]) : [clampN(node.by, -1e3, 1e3, 1), clampN(node.by, -1e3, 1e3, 1), clampN(node.by, -1e3, 1e3, 1)]; return fromPts(corners(b).map((p) => p.map((v, i) => v * sc[i]))); }
      case "mirror": { const ax = node.axis === "y" ? 1 : node.axis === "z" ? 2 : 0, m = Math.max(Math.abs(b[0][ax]), Math.abs(b[1][ax])), lo = b[0].slice(), hi = b[1].slice(); lo[ax] = -m; hi[ax] = m; return box(lo, hi); }
      case "offset": case "round": case "inflate": return grow(b, clampN(node.r, -50, 50, 0.05));
      case "displace": return grow(b, clampN(node.amp, 0, 3, 0.08));
      case "repeat": { const sp = vec3(node.spacing, [1, 0, 0]), c = [0, 1, 2].map((i) => Math.round(clampN(node.count && node.count[i], 1, 12, i === 0 ? 3 : 1))); return box(b[0].map((v, i) => v - (Math.abs(sp[i]) * (c[i] - 1)) / 2), b[1].map((v, i) => v + (Math.abs(sp[i]) * (c[i] - 1)) / 2)); }
      case "twist": case "polar": { const ax = node.mod === "twist" ? 1 : node.axis === "x" ? 0 : node.axis === "z" ? 2 : 1, o = [0, 1, 2].filter((i) => i !== ax), R = Math.max(...corners(b).map((p) => Math.hypot(p[o[0]], p[o[1]]))), lo = b[0].slice(), hi = b[1].slice(); lo[o[0]] = lo[o[1]] = -R; hi[o[0]] = hi[o[1]] = R; return box(lo, hi); }
      case "bend": { const R = Math.max(...corners(b).map((p) => Math.hypot(p[0], p[1]))); return box([-R, -R, b[0][2]], [R, R, b[1][2]]); }
      case "taper": { const m = Math.max(clampN(node.from, 0.01, 20, 1), clampN(node.to, 0.01, 20, 0.3), 1); return box([b[0][0] * m, b[0][1], b[0][2] * m], [b[1][0] * m, b[1][1], b[1][2] * m]); }
      default: return b; // shell, hollow, onion: inside the original surface
    }
  }
  return null;
}

/** A conservative bounding box by coarse sampling: finds where the surface can be, then pads it. */
export function sdfBounds(f, extent = 3, probe = 28, domain = null) {
  // the search box: the analytic bounds when known (padded), else a cube of half-size `extent` about the origin
  const D = domain || [[-extent, -extent, -extent], [extent, extent, extent]];
  const n = probe, step = Math.max(D[1][0] - D[0][0], D[1][1] - D[0][1], D[1][2] - D[0][2]) / n; let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const nx = Math.max(1, Math.ceil((D[1][0] - D[0][0]) / step)), ny = Math.max(1, Math.ceil((D[1][1] - D[0][1]) / step)), nz = Math.max(1, Math.ceil((D[1][2] - D[0][2]) / step));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) {
    const x = D[0][0] + i * step, y = D[0][1] + j * step, z = D[0][2] + k * step;
    if (f(x, y, z) < step * 0.9) { lo = [Math.min(lo[0], x), Math.min(lo[1], y), Math.min(lo[2], z)]; hi = [Math.max(hi[0], x), Math.max(hi[1], y), Math.max(hi[2], z)]; }
  }
  if (lo[0] === Infinity) return null;
  const pad = step * 1.5; return [[lo[0] - pad, lo[1] - pad, lo[2] - pad], [hi[0] + pad, hi[1] + pad, hi[2] + pad]];
}

/**
 * Naive Surface Nets: one vertex per surface-crossing cell (placed at the mean of its edge crossings), one quad per crossing edge.
 * Smooth, watertight, and far fewer artefacts than marching cubes on SDFs. Normals come from the SDF gradient (so shading is smooth
 * even at low resolution). `smooth` runs Taubin smoothing (no shrinkage). Returns typed arrays ready for a BufferGeometry.
 */
export function meshSdf(f, options = {}) {
  const ext = options.extent || 3;
  // options.domain: analytic bounds of the tree (sdfAabb); the probe then searches only there, so nothing is clipped at +-extent
  const dom = options.domain && options.domain[0].every((v, i) => Number.isFinite(v) && Number.isFinite(options.domain[1][i]) && options.domain[1][i] >= v) ? options.domain.map((c) => c.map((v, i) => v + (c === options.domain[0] ? -1 : 1) * 0.02)) : null;
  let bounds = options.bounds || sdfBounds(f, ext, 28, dom);
  if (!bounds) return { positions: new Float32Array(0), normals: new Float32Array(0), indices: new Uint32Array(0) };
  const target = Math.round(clampN(options.res, SDF_LIMITS.minRes, SDF_LIMITS.maxRes, 48));
  const size = [bounds[1][0] - bounds[0][0], bounds[1][1] - bounds[0][1], bounds[1][2] - bounds[0][2]];
  const cell = Math.max(size[0], size[1], size[2]) / target;
  const N = [Math.max(2, Math.ceil(size[0] / cell)), Math.max(2, Math.ceil(size[1] / cell)), Math.max(2, Math.ceil(size[2] / cell))];
  const [nx, ny, nz] = N, sx = nx + 1, sy = ny + 1, sz = nz + 1;
  const o = bounds[0], val = new Float32Array(sx * sy * sz);
  const idx = (i, j, k) => i + sx * (j + sy * k);
  for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) val[idx(i, j, k)] = f(o[0] + i * cell, o[1] + j * cell, o[2] + k * cell);
  const vid = new Int32Array(nx * ny * nz).fill(-1), pos = [];
  const cidx = (i, j, k) => i + nx * (j + ny * k);
  const EDGES = [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [3, 7], [2, 6]];
  const corner = (c) => [c & 1, (c >> 1) & 1, (c >> 2) & 1];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const v = new Array(8); let mask = 0;
    for (let c = 0; c < 8; c++) { const [a, b, d] = corner(c); v[c] = val[idx(i + a, j + b, k + d)]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sxp = 0, syp = 0, szp = 0, cnt = 0;
    for (const [e0, e1] of EDGES) {
      const a = v[e0], b = v[e1]; if ((a < 0) === (b < 0)) continue;
      const t = a / (a - b), c0 = corner(e0), c1 = corner(e1);
      sxp += c0[0] + (c1[0] - c0[0]) * t; syp += c0[1] + (c1[1] - c0[1]) * t; szp += c0[2] + (c1[2] - c0[2]) * t; cnt++;
    }
    vid[cidx(i, j, k)] = pos.length / 3;
    pos.push(o[0] + (i + sxp / cnt) * cell, o[1] + (j + syp / cnt) * cell, o[2] + (k + szp / cnt) * cell);
  }
  const idxs = [];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idxs.push(a, b, c, a, c, d); else idxs.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    const a = val[idx(i, j, k)] < 0;
    // x edge (i,j,k)-(i+1,j,k)
    if (i < nx && (val[idx(i + 1, j, k)] < 0) !== a) quad(vid[cidx(i, j - 1, k - 1)], vid[cidx(i, j, k - 1)], vid[cidx(i, j, k)], vid[cidx(i, j - 1, k)], a);
    // y edge
    if (j < ny && (val[idx(i, j + 1, k)] < 0) !== a) quad(vid[cidx(i - 1, j, k - 1)], vid[cidx(i - 1, j, k)], vid[cidx(i, j, k)], vid[cidx(i, j, k - 1)], a);
    // z edge
    if (k < nz && (val[idx(i, j, k + 1)] < 0) !== a) quad(vid[cidx(i - 1, j - 1, k)], vid[cidx(i, j - 1, k)], vid[cidx(i, j, k)], vid[cidx(i - 1, j, k)], a);
  }
  const positions = new Float32Array(pos), indices = new Uint32Array(idxs);
  // Taubin smoothing (lambda/mu) over the mesh graph: rounds the voxel stair-steps without shrinking the volume.
  const smoothN = Math.round(clampN(options.smooth, 0, 12, 1));
  if (smoothN > 0 && indices.length) {
    const nb = Array.from({ length: positions.length / 3 }, () => new Set());
    for (let t = 0; t < indices.length; t += 3) { const a = indices[t], b = indices[t + 1], c = indices[t + 2]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
    const tmp = new Float32Array(positions.length);
    const pass = (lam) => { for (let v = 0; v < nb.length; v++) { const s = nb[v]; if (!s.size) { tmp[3 * v] = positions[3 * v]; tmp[3 * v + 1] = positions[3 * v + 1]; tmp[3 * v + 2] = positions[3 * v + 2]; continue; } let ax = 0, ay = 0, az = 0; for (const u of s) { ax += positions[3 * u]; ay += positions[3 * u + 1]; az += positions[3 * u + 2]; } ax /= s.size; ay /= s.size; az /= s.size; tmp[3 * v] = positions[3 * v] + lam * (ax - positions[3 * v]); tmp[3 * v + 1] = positions[3 * v + 1] + lam * (ay - positions[3 * v + 1]); tmp[3 * v + 2] = positions[3 * v + 2] + lam * (az - positions[3 * v + 2]); } positions.set(tmp); };
    for (let it = 0; it < smoothN; it++) { pass(0.5); pass(-0.53); }
  }
  // Normals: the SDF gradient at each vertex (central differences) gives smooth shading that follows the true surface.
  const normals = new Float32Array(positions.length), e = cell * 0.5;
  for (let v = 0; v < positions.length; v += 3) {
    const x = positions[v], y = positions[v + 1], z = positions[v + 2];
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1; normals[v] = gx / l; normals[v + 1] = gy / l; normals[v + 2] = gz / l;
  }
  return { positions, normals, indices, bounds, cell };
}

/**
 * A through-cut or pocket between nested straight prisms needs no volume grid. Intersect rays from the
 * bore with both boundaries. Include every corner direction to preserve flat faces exactly.
 * Unsupported, touching, tilted or enclosed cuts delegate to general CSG.
 */
export function profileCut(tree, segments = 48) {
  if (tree?.op !== "subtract" || tree.of?.length !== 2) return null;
  const outer = tree.of[0];
  let inner = tree.of[1], x = 0, y = 0, z = 0;
  if (inner.mod === "translate") { [x,y,z] = inner.by; inner = inner.of[0]; }
  if (inner.mod === "rotate" && inner.quat) {
    const qlen=Math.hypot(...inner.quat);
    const [i,j,k,w]=inner.quat.map(v=>v/qlen), tool=inner.of[0];
    if (inner.quat.slice(0,3).every(v=>Math.abs(v)<1e-8)) inner=tool;
    else if (tool.prim==="cylinder" && !tool.round && outer.prim==="box" && !outer.round) {
      // Rotate the bore's local axis. A cyclic basis change keeps triangle winding
      // and permits exactly the same pocket algorithm on any pair of opposite faces.
      const dir=[2*(i*j-k*w),1-2*(i*i+k*k),2*(j*k+i*w)];
      const axis=dir.findIndex(v=>Math.abs(Math.abs(v)-1)<1e-8);
      if(axis<0 || dir.some((v,k)=>k!==axis&&Math.abs(v)>2e-6)) return null;
      const order=[(axis+2)%3,axis,(axis+1)%3];
      const mesh=profileCut({op:"subtract",of:[{prim:"box",size:order.map(k=>outer.size[k])},
        {mod:"translate",by:order.map(k=>[x,y,z][k]),of:[tool]}]},segments);
      if(!mesh || axis===1) return mesh;
      const p=mesh.positions;
      for(let v=0;v<p.length;v+=3) {
        const a=p[v],b=p[v+1],c=p[v+2];
        p[v+order[0]]=a;p[v+axis]=b;p[v+order[2]]=c;
      }
      return mesh;
    }
  }
  const dims = p => p.prim === "box" && !p.round ? p.size.map(v=>v/2) : p.prim === "cylinder" && !p.round ? [p.r,p.h/2,p.r] : null;
  const a = dims(outer), b = dims(inner);
  if (!a || !b || Math.abs(x)+b[0] >= a[0] || Math.abs(z)+b[2] >= a[2]) return null;
  const lo=Math.max(-a[1],y-b[1]), hi=Math.min(a[1],y+b[1]);
  if (hi-lo<1e-6 || (lo>-a[1] && hi<a[1])) return null;
  const top=hi===a[1],bottom=lo===-a[1];
  const circle = inner.prim === "cylinder", round = outer.prim === "cylinder";
  const n = Math.min(128,Math.max(12,Math.round(segments)));
  if (round && (circle ? Math.hypot(x,z)+b[0] : Math.hypot(Math.abs(x)+b[0],Math.abs(z)+b[2])) >= a[0]*Math.cos(Math.PI/n)) return null;
  const angles = [];
  if (circle || round) for (let i=0;i<n;i++) angles.push(i*2*Math.PI/n);
  for (const sx of [-1,1]) for (const sz of [-1,1]) {
    if (!round) angles.push(Math.atan2(sz*a[2]-z,sx*a[0]-x));
    if (!circle) angles.push(Math.atan2(sz*b[2],sx*b[0]));
  }
  const tau=2*Math.PI;
  const rays=angles.map(t=>(t+tau)%tau).sort((u,v)=>u-v).filter((t,i,list)=>!i || t-list[i-1]>1e-6);
  if (tau-rays.at(-1)+rays[0]<1e-6) rays.pop();
  const pos=[],idx=[];
  for (const angle of rays) {
    const u=Math.cos(angle),v=Math.sin(angle);
    const side=(w,d,cx,cz)=>Math.min((w-Math.sign(u)*cx)/Math.abs(u),(d-Math.sign(v)*cz)/Math.abs(v));
    const dot=x*u+z*v;
    const far=round ? Math.sqrt(dot*dot+a[0]*a[0]-x*x-z*z)-dot : side(a[0],a[2],x,z);
    const near=circle ? b[0] : side(b[0],b[2],0,0);
    pos.push(x+far*u,-a[1],z+far*v,x+far*u,a[1],z+far*v,x+near*u,lo,z+near*v,x+near*u,hi,z+near*v);
  }
  const count=pos.length/3, bands=[[0,1],[3,2]];
  if(top) bands.push([1,3]); else pos.push(x,a[1],z,x,hi,z);
  if(bottom) bands.push([2,0]); else pos.push(x,-a[1],z,x,lo,z);
  for(let i=0;i<count;i+=4){
    const next=(i+4)%count;
    for(const [l,h] of bands) idx.push(i+l,i+h,next+h,i+l,next+h,next+l);
    if(!bottom) idx.push(count,i,next,count+1,next+2,i+2);
    if(!top) idx.push(count,next+1,i+1,count+1,i+3,next+3);
  }
  return {positions:new Float32Array(pos),indices:new Uint32Array(idx)};
}
