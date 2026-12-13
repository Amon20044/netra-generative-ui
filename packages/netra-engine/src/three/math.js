// Netra 3D math: the lowest deterministic layer. Pure functions, no Three.js, no eval, no randomness except seeded.
// Inlined into the engine by scripts/gen-three-engine.mjs and imported directly by the tests.

// ---------------------------------------------------------------- safe expression evaluator
// Grammar: expr := term (('+'|'-') term)* ; term := unary (('*'|'/'|'%') unary)* ; unary := ('-'|'+') unary | power ;
// power := atom ('^' unary)? ; atom := number | name | name '(' args ')' | '(' expr ')'.
const FUNCS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, exp: Math.exp, log: Math.log, ln: Math.log, log2: Math.log2, log10: Math.log10,
  sqrt: Math.sqrt, abs: Math.abs, pow: Math.pow, min: Math.min, max: Math.max, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  sign: Math.sign, hypot: Math.hypot,
  clamp: (v, a, b) => Math.min(b, Math.max(a, v)),
  mix: (a, b, t) => a + (b - a) * t,
  sigmoid: (v) => 1 / (1 + Math.exp(-v)),
  relu: (v) => Math.max(0, v),
  gauss: (v, s) => Math.exp(-(v * v) / (2 * (s || 1) * (s || 1))),
};
const CONSTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

/** Compile a formula to a function of a scope object. Returns null if the formula is invalid or too long. Never throws. */
export function compileExpr(src, strict = false) {
  if (typeof src !== "string" || src.length > 160 || !/^[0-9a-zA-Z_+\-*/^%().,\s]+$/.test(src)) return null;
  const tokens = src.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[a-zA-Z_]\w*|[-+*/^%(),]/g);
  if (!tokens || tokens.join("").length < src.replace(/\s+/g, "").length) return null;
  let i = 0;
  const peek = () => tokens[i], next = () => tokens[i++];
  let depth = 0;
  const num = (v) => () => v;
  function atom() {
    const t = next();
    if (t === undefined) throw new Error("end");
    if (/^[\d.]/.test(t)) return num(parseFloat(t));
    if (t === "(") {
      if (++depth > 24) throw new Error("deep");
      const e = expr();
      if (next() !== ")") throw new Error(")");
      depth--;
      return e;
    }
    if (/^[a-zA-Z_]/.test(t)) {
      if (peek() === "(") {
        next();
        const args = [];
        if (peek() !== ")") { args.push(expr()); while (peek() === ",") { next(); args.push(expr()); } }
        if (next() !== ")") throw new Error(")");
        const f = Object.hasOwn(FUNCS,t) ? FUNCS[t] : null;
        if (!f || args.length === 0) throw new Error("fn " + t);
        return (s) => f(...args.map((a) => a(s)));
      }
      if (Object.hasOwn(CONSTS,t)) return num(CONSTS[t]);
      return (s) => { const v = s[t]; if (strict && !Number.isFinite(v)) throw Error("Unknown scalar "+t); return typeof v === "number" ? v : 0; };
    }
    throw new Error("tok " + t);
  }
  function power() {
    const base = atom();
    if (peek() === "^") { next(); const exp = unary(); return (s) => Math.pow(base(s), exp(s)); }
    return base;
  }
  function unary() {
    if (peek() === "-") { next(); const u = unary(); return (s) => -u(s); }
    if (peek() === "+") { next(); return unary(); }
    return power();
  }
  function term() {
    let l = unary();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = next(), r = unary(), a = l;
      l = op === "*" ? (s) => a(s) * r(s) : op === "/" ? (s) => a(s) / r(s) : (s) => a(s) % r(s);
    }
    return l;
  }
  function expr() {
    let l = term();
    while (peek() === "+" || peek() === "-") {
      const op = next(), r = term(), a = l;
      l = op === "+" ? (s) => a(s) + r(s) : (s) => a(s) - r(s);
    }
    return l;
  }
  try {
    const f = expr();
    if (i !== tokens.length) return null;
    return (scope) => { const v = f(scope || {}); if (strict && !Number.isFinite(v)) throw Error("Non-finite result"); return Number.isFinite(v) ? v : 0; };
  } catch (e) {
    return null;
  }
}

// ---------------------------------------------------------------- seeded randomness + noise
/** Mulberry32: tiny, fast, deterministic. */
export function rng(seed) {
  let a = (seed | 0) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Standard normal from two uniforms (Box-Muller). */
export function gaussian(rand) {
  const u = Math.max(1e-9, rand()), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function hash3(x, y, z, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
/** Smooth value noise in [-1, 1]. Same input, same output, everywhere. */
export function noise3(x, y, z, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = fade(xf), v = fade(yf), w = fade(zf);
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz, seed);
  const l = (a, b, t) => a + (b - a) * t;
  const n = l(
    l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v),
    w,
  );
  return n * 2 - 1;
}
/** Fractal noise: layered octaves (organic folds, terrain, membranes). */
export function fbm(x, y, z, seed = 0, octaves = 3) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let o = 0; o < octaves; o++) { sum += noise3(x * freq, y * freq, z * freq, seed + o * 17) * amp; norm += amp; amp *= 0.5; freq *= 2; }
  return sum / norm;
}

// ---------------------------------------------------------------- curves
/** Uniform Catmull-Rom through points (arrays of 3), sampled at u in [0,1]. */
export function catmullRom(points, u, closed = false) {
  const n = points.length;
  if (n === 0) return [0, 0, 0];
  if (n === 1) return points[0].slice();
  const segs = closed ? n : n - 1;
  const f = Math.min(Math.max(u, 0), 1) * segs;
  const i = Math.min(segs - 1, Math.floor(f)), t = f - i;
  const at = (k) => points[closed ? ((k % n) + n) % n : Math.min(n - 1, Math.max(0, k))];
  const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2), t2 = t * t, t3 = t2 * t;
  return [0, 1, 2].map((d) => 0.5 * (2 * p1[d] + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3));
}
export function sampleCurve(points, count, closed = false) {
  return Array.from({ length: count }, (_, k) => catmullRom(points, count === 1 ? 0 : k / (count - 1), closed));
}

// ---------------------------------------------------------------- numerics for explainers
/** Numerical gradient of f(x, y) by central differences. */
export function gradient2(f, x, y, h = 1e-3) {
  return [(f(x + h, y) - f(x - h, y)) / (2 * h), (f(x, y + h) - f(x, y - h)) / (2 * h)];
}
/** Plain gradient descent on a 2-D surface. Returns the path including the start. Bounded and deterministic. */
export function gradientDescent(f, start, lr, steps, bound = 50) {
  const path = [[start[0], start[1]]];
  let [x, y] = start;
  for (let k = 0; k < Math.min(steps, 400); k++) {
    const [gx, gy] = gradient2(f, x, y);
    x -= lr * gx; y -= lr * gy;
    x = Math.max(-bound, Math.min(bound, x)); y = Math.max(-bound, Math.min(bound, y));
    path.push([x, y]);
    if (Math.hypot(gx, gy) < 1e-4) break;
  }
  return path;
}
/** One RK4 step of a damped pendulum: theta'' = -(g/L) sin(theta) - c theta'. */
export function pendulumStep(theta, omega, L, g, damping, dt) {
  const acc = (th, om) => -(g / Math.max(0.05, L)) * Math.sin(th) - damping * om;
  const k1t = omega, k1o = acc(theta, omega);
  const k2t = omega + 0.5 * dt * k1o, k2o = acc(theta + 0.5 * dt * k1t, omega + 0.5 * dt * k1o);
  const k3t = omega + 0.5 * dt * k2o, k3o = acc(theta + 0.5 * dt * k2t, omega + 0.5 * dt * k2o);
  const k4t = omega + dt * k3o, k4o = acc(theta + dt * k3t, omega + dt * k3o);
  return [theta + (dt / 6) * (k1t + 2 * k2t + 2 * k3t + k4t), omega + (dt / 6) * (k1o + 2 * k2o + 2 * k3o + k4o)];
}
/** Ideal projectile: positions over time plus flight time, range and apex height. */
export function projectile(angleDeg, speed, g, samples = 60) {
  const a = (angleDeg * Math.PI) / 180, vx = speed * Math.cos(a), vy = speed * Math.sin(a), gg = Math.max(0.1, g);
  const flight = (2 * vy) / gg;
  const pts = Array.from({ length: samples }, (_, k) => { const t = (flight * k) / (samples - 1); return [vx * t, Math.max(0, vy * t - 0.5 * gg * t * t), t]; });
  return { pts, flight, range: vx * flight, apex: (vy * vy) / (2 * gg), vx, vy };
}

// ---------------------------------------------------------------- colour ramps
const RAMPS = {
  viridis: [[0.267, 0.005, 0.329], [0.229, 0.322, 0.546], [0.128, 0.567, 0.551], [0.369, 0.789, 0.383], [0.993, 0.906, 0.144]],
  heat: [[0.1, 0.2, 0.8], [0.15, 0.7, 0.85], [0.95, 0.85, 0.2], [0.95, 0.4, 0.15], [0.85, 0.1, 0.2]],
  cool: [[0.45, 0.2, 0.85], [0.3, 0.45, 0.95], [0.2, 0.75, 0.95], [0.35, 0.95, 0.75], [0.9, 1, 0.9]],
};
/** Sample a colour ramp at t in [0,1] -> [r,g,b] in 0..1. */
export function ramp(t, name = "viridis") {
  const r = RAMPS[name] || RAMPS.viridis;
  const f = Math.min(Math.max(t, 0), 1) * (r.length - 1), i = Math.min(r.length - 2, Math.floor(f)), k = f - i;
  return [0, 1, 2].map((d) => r[i][d] + (r[i + 1][d] - r[i][d]) * k);
}

/**
 * A body lofted through MEASURED half-sections (a car, a hull, a fuselage, a bottle): `stations` = [[x, [[w, y], ...]], ...], each
 * station the outline of one cross-section on the +z side, from bottom centre to top centre (w = half width, y = height); every
 * station has the same point count. The surface is mirrored across z = 0.
 *  - resampled to `steps` stations along x by linear interpolation, the original stations kept (creases live there);
 *  - `arches` [{x, y, r}]: points `lift` (default 2, 3, 4) rise over a wheel arch: y >= y_a + sqrt(r^2 - (x - x_a)^2) (+ a step per row);
 *  - `mono`: the first `mono` points are kept monotone up the lower side (hoods may sit below fenders above that);
 *  - every triangle is wound so its normal points away from the section's centre line (no hand-tuned winding, any table works);
 *  - `bands` [[j0, j1, x0?, x1?], ...]: only strips j0..j1-1 (strip j joins point j and j+1) whose span middle lies in [x0, x1];
 *    with no bands every strip is kept; `caps` closes both ends with fans from the section centre.
 * Returns { p, i } (indexed, unwelded across the mirror so creases stay sharp).
 */
export function sectionLoft(stationsIn, o = {}) {
  const st = (Array.isArray(stationsIn) ? stationsIn : []).filter((s) => Array.isArray(s) && Array.isArray(s[1]) && s[1].length >= 2).slice(0, 48)
    .map((s) => [Number(s[0]) || 0, s[1].slice(0, 24).map((q) => [Math.max(0, Number(q[0]) || 0), Number(q[1]) || 0])]);
  if (st.length < 2) return { p: [], i: [] };
  const N = Math.min(...st.map((s) => s[1].length));
  for (const s of st) s[1] = s[1].slice(0, N);
  st.sort((a, b) => a[0] - b[0]);
  const xmin = st[0][0], xmax = st[st.length - 1][0];
  const steps = Math.max(2, Math.min(240, Math.round(o.steps || 90)));
  const sample = (x) => {
    x = Math.min(xmax, Math.max(xmin, x));
    let k = 0; while (k < st.length - 2 && x > st[k + 1][0]) k++;
    const a = st[k], b = st[k + 1], u = (x - a[0]) / (b[0] - a[0] || 1);
    return a[1].map((q, j) => [q[0] + (b[1][j][0] - q[0]) * u, q[1] + (b[1][j][1] - q[1]) * u]);
  };
  const X = [...new Set([...st.map((s) => s[0]), ...Array.from({ length: steps }, (_, k) => xmin + ((xmax - xmin) * k) / (steps - 1))].map((v) => +v.toFixed(5)))].sort((a, b) => a - b);
  const arches = (Array.isArray(o.arches) ? o.arches : []).slice(0, 8).filter((a) => a && Number.isFinite(+a.x) && Number.isFinite(+a.y) && +a.r > 0);
  const lift = (Array.isArray(o.lift) ? o.lift : [2, 3, 4]).map((j) => Math.round(+j)).filter((j) => j > 0 && j < N);
  const liftStep = Number.isFinite(+o.liftStep) ? +o.liftStep : 0.012, mono = Math.max(1, Math.min(N, Math.round(o.mono === undefined ? N : +o.mono)));
  const rings = X.map((x) => {
    const h = sample(x).map((q) => [q[0], q[1]]);
    for (const A of arches) { const dx = x - A.x; if (Math.abs(dx) < A.r) { const ay = +A.y + Math.sqrt(A.r * A.r - dx * dx); lift.forEach((j, k) => { if (h[j][1] < ay + k * liftStep) h[j][1] = ay + k * liftStep; }); } }
    for (let j = 1; j < Math.min(N, mono + 1); j++) h[j][1] = Math.max(h[j][1], h[j - 1][1]);
    return h;
  });
  const bands = Array.isArray(o.bands) && o.bands.length ? o.bands.slice(0, 32).map((b) => [Math.round(+b[0] || 0), Math.round(b[1] === undefined ? N - 1 : +b[1]), b[2] === undefined || b[2] === null ? -Infinity : +b[2], b[3] === undefined || b[3] === null ? Infinity : +b[3]]) : null;
  const keep = (j, xm) => !bands || bands.some((b) => j >= b[0] && j < b[1] && xm >= b[2] && xm <= b[3]);
  const p = [], i = [];
  const tri = (a, b, c, ref) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-14) return;
    const ox = (a[0] + b[0] + c[0]) / 3 - ref[0], oy = (a[1] + b[1] + c[1]) / 3 - ref[1], oz = (a[2] + b[2] + c[2]) / 3 - ref[2];
    const k = p.length / 3;
    p.push(...a, ...(nx * ox + ny * oy + nz * oz >= 0 ? [...b, ...c] : [...c, ...b]));
    i.push(k, k + 1, k + 2);
  };
  const cy = (r) => (rings[r][0][1] + rings[r][N - 1][1]) / 2;
  for (let r = 0; r < X.length - 1; r++) {
    const A = rings[r], B = rings[r + 1], xm = (X[r] + X[r + 1]) / 2, ref = [xm, (cy(r) + cy(r + 1)) / 2, 0];
    for (let j = 0; j < N - 1; j++) {
      if (!keep(j, xm)) continue;
      for (const s of [1, -1]) {
        const a = [X[r], A[j][1], A[j][0] * s], b = [X[r + 1], B[j][1], B[j][0] * s], c = [X[r + 1], B[j + 1][1], B[j + 1][0] * s], d = [X[r], A[j + 1][1], A[j + 1][0] * s];
        tri(a, b, c, ref); tri(a, c, d, ref);
      }
    }
  }
  if (o.caps) {
    const xc = (xmin + xmax) / 2;
    for (const ri of [0, X.length - 1]) {
      const R = rings[ri], x = X[ri], c = R.reduce((s, q) => s + q[1], 0) / N;
      for (let j = 0; j < N - 1; j++) for (const s of [1, -1]) tri([x, c, 0], [x, R[j][1], R[j][0] * s], [x, R[j + 1][1], R[j + 1][0] * s], [xc, c, 0]);
    }
  }
  return { p, i };
}

/** Bounds of a section loft before arches (arches only raise points inside the outline's own range): { lo, hi } in its own frame. */
export function sectionBounds(stationsIn) {
  const st = (Array.isArray(stationsIn) ? stationsIn : []).filter((s) => Array.isArray(s) && Array.isArray(s[1]));
  if (!st.length) return null;
  let x0 = Infinity, x1 = -Infinity, w = 0, y0 = Infinity, y1 = -Infinity;
  for (const s of st) { const x = Number(s[0]) || 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); for (const q of s[1]) { w = Math.max(w, Math.abs(Number(q[0]) || 0)); const y = Number(q[1]) || 0; y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
  return { lo: [x0, y0, -w], hi: [x1, y1, w] };
}

/**
 * Creased vertex normals (a non-indexed copy): each triangle corner averages the normals of the triangles that share its position
 * and turn from its own triangle by less than `creaseDeg` (area-weighted). Smooth across gentle curvature, sharp across a crease.
 */
export function creasedNormals(m, creaseDeg = 30) {
  const P = m.p, I = m.i && m.i.length ? m.i : Array.from({ length: P.length / 3 }, (_, k) => k);
  const T = I.length / 3, fn = new Float64Array(T * 3), cosC = Math.cos((Math.max(0, Math.min(180, creaseDeg)) * Math.PI) / 180);
  const key = (k) => `${Math.round(P[3 * k] * 1e5)},${Math.round(P[3 * k + 1] * 1e5)},${Math.round(P[3 * k + 2] * 1e5)}`;
  const at = new Map();
  for (let t = 0; t < T; t++) {
    const a = I[3 * t], b = I[3 * t + 1], c = I[3 * t + 2];
    const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2], vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
    fn[3 * t] = uy * vz - uz * vy; fn[3 * t + 1] = uz * vx - ux * vz; fn[3 * t + 2] = ux * vy - uy * vx;
    for (const v of [a, b, c]) { const k = key(v); (at.get(k) || at.set(k, []).get(k)).push(t); }
  }
  const unit = (t) => { const l = Math.hypot(fn[3 * t], fn[3 * t + 1], fn[3 * t + 2]) || 1; return [fn[3 * t] / l, fn[3 * t + 1] / l, fn[3 * t + 2] / l]; };
  const p = new Array(T * 9), n = new Array(T * 9);
  for (let t = 0; t < T; t++) {
    const own = unit(t);
    for (let c = 0; c < 3; c++) {
      const v = I[3 * t + c];
      let sx = 0, sy = 0, sz = 0;
      for (const u of at.get(key(v))) { const nu = unit(u); if (nu[0] * own[0] + nu[1] * own[1] + nu[2] * own[2] >= cosC) { sx += fn[3 * u]; sy += fn[3 * u + 1]; sz += fn[3 * u + 2]; } }
      const l = Math.hypot(sx, sy, sz) || 1, o = 9 * t + 3 * c;
      p[o] = P[3 * v]; p[o + 1] = P[3 * v + 1]; p[o + 2] = P[3 * v + 2];
      n[o] = sx / l; n[o + 1] = sy / l; n[o + 2] = sz / l;
    }
  }
  return { p, i: [], n };
}
