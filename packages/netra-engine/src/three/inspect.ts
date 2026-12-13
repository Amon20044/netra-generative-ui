/**
 * The agent's geometric eyes. Pure (runs in Workers and Node): meshes every free-form solid with the same SDF kernel the renderer uses and measures it,
 * so a loop can check its own work without a browser: is the boolean empty, is the surface watertight, how many holes, how many separate pieces,
 * how big. Visual (screenshot) verification is a separate, browser-side step.
 */
import { halfExtents } from "./anchors.js";
import { compileSdf, meshSdf, profileCut } from "./sdf.generated.js";
import { normalizeScene3D, type Scene3DPart } from "./spec.js";
import { eulerToQuat, rotateVec } from "./ops.js";

export interface PartInspection {
  id: string;
  type: string;
  /** World-ish AABB: for solids, mesh bounds offset by the part position (rotation and scale of the part are ignored: an estimate). */
  bounds: [[number, number, number], [number, number, number]] | null;
  /** Free-form solids only: */
  volume?: number;
  watertight?: boolean;
  /** Separate connected pieces. */
  components?: number;
  /** Through-holes (genus) summed over pieces. 0 for a ball, 1 for a torus or a block with one bore. */
  holes?: number;
  triangles?: number;
}

export interface InspectIssue {
  id: string;
  rule:
    | "empty-solid" | "not-watertight" | "floating-pieces" | "out-of-frame" | "disconnected"
    | "pokes-through" | "hidden-label" | "end-on-view" | "invisible-anchor" | "self-spinning-copies" | "far-pivot" | "motion-conflict" | "scale-ratio" | "lying-wheel";
  /** error / warn: worth a repair round. info: handled automatically (reported, never a reason to rebuild). */
  severity: "error" | "warn" | "info";
  message: string;
}

export interface SceneInspection {
  parts: PartInspection[];
  bounds: [[number, number, number], [number, number, number]] | null;
  issues: InspectIssue[];
}

type V3 = [number, number, number];

type Q4 = [number, number, number, number];
const quatOf = (p: Scene3DPart): Q4 => (p.quat && p.quat.length === 4 ? (p.quat as Q4) : eulerToQuat((p.rot ?? [0, 0, 0]) as V3));
const conj = (q: Q4): Q4 => [-q[0], -q[1], -q[2], q[3]];

/** The part's own box (local frame): centre offset and half sizes. Null for shapes measured another way (sdf). */
function localBox(part: Scene3DPart): { center: V3; half: V3 } | null {
  const s = part.size ?? [];
  const h = (v: number | undefined, d: number) => (typeof v === "number" ? v : d) / 2;
  if (part.type === "lathe" && Array.isArray(part.points) && part.points.length > 1) {
    const pts = part.points as Array<[number, number]>;
    const r = Math.max(...pts.map((q) => Math.abs(q[0]))), y0 = Math.min(...pts.map((q) => q[1])), y1 = Math.max(...pts.map((q) => q[1]));
    return { center: [0, (y0 + y1) / 2, 0], half: [r, Math.max(0.001, (y1 - y0) / 2), r] };
  }
  if ((part.type === "tube" || part.type === "stream" || part.type === "ribbon") && Array.isArray(part.points) && part.points.length > 1) {
    const pts = part.points as unknown as number[][], rad = part.type === "ribbon" ? Math.max((s[0] ?? 2) / 2, s[1] ?? 0.12) : typeof s[0] === "number" ? s[0] : 0.05;
    const lo = [0, 1, 2].map((k) => Math.min(...pts.map((q) => q[k] ?? 0)) - rad), hi = [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k] ?? 0)) + rad);
    return { center: [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2], half: [(hi[0]! - lo[0]!) / 2, (hi[1]! - lo[1]!) / 2, (hi[2]! - lo[2]!) / 2] };
  }
  if (part.type === "sdf" || part.type === "proc" || part.type === "obj") return null;
  if (part.type === "loft" && Array.isArray(part.stations) && part.stations.length > 1) {
    const st = part.stations as number[][], x0 = Math.min(...st.map((q) => q[0]!)), x1 = Math.max(...st.map((q) => q[0]!));
    const y0 = Math.min(...st.map((q) => (q[3] ?? 0) - (q[2] ?? 0) / 2)), y1 = Math.max(...st.map((q) => (q[3] ?? 0) + (q[2] ?? 0) / 2)), z = Math.max(...st.map((q) => (q[1] ?? 0) / 2));
    return { center: [(x0 + x1) / 2, (y0 + y1) / 2, 0], half: [Math.max(0.001, (x1 - x0) / 2), Math.max(0.001, (y1 - y0) / 2), Math.max(0.001, z)] };
  }
  if (part.type === "polymesh" && Array.isArray(part.vertices) && part.vertices.length) {
    const vs = part.vertices as number[][], lo = [0, 1, 2].map((k) => Math.min(...vs.map((v) => v[k] ?? 0))), hi = [0, 1, 2].map((k) => Math.max(...vs.map((v) => v[k] ?? 0)));
    return { center: [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2], half: [(hi[0]! - lo[0]!) / 2, (hi[1]! - lo[1]!) / 2, (hi[2]! - lo[2]!) / 2] };
  }
  if (part.type === "gear") { const r = (s[0] ?? 0.5) * 1.12; return { center: [0, 0, 0], half: [r, r, (s[1] ?? 0.12) / 2] }; }
  // an extruded sketch sits where its outline is (not centred on the part's origin), centred on its depth
  if (part.type === "extrude" && Array.isArray(part.points) && part.points.length > 2) {
    const pts = part.points as Array<[number, number]>, d = (typeof part.depth === "number" ? part.depth : 0.5) / 2 + (typeof part.bevel === "number" ? part.bevel : 0);
    const x0 = Math.min(...pts.map((q) => q[0])), x1 = Math.max(...pts.map((q) => q[0])), y0 = Math.min(...pts.map((q) => q[1])), y1 = Math.max(...pts.map((q) => q[1]));
    return { center: [(x0 + x1) / 2, (y0 + y1) / 2, 0], half: [Math.max(0.001, (x1 - x0) / 2), Math.max(0.001, (y1 - y0) / 2), d] };
  }
  const b = part.base?.size ?? s;
  const half: V3 =
    part.type === "sphere" ? [s[0] ?? 0.5, s[0] ?? 0.5, s[0] ?? 0.5]
    : part.type === "box" || part.type === "mesh" ? [h(b[0], 1), h(b[1], 1), h(b[2], 1)]
    : part.type === "cylinder" ? [Math.max(s[0] ?? 0.4, s[1] ?? 0.4), h(s[2], 1), Math.max(s[0] ?? 0.4, s[1] ?? 0.4)]
    : part.type === "capsule" ? [s[0] ?? 0.3, (s[1] ?? 1) / 2 + (s[0] ?? 0.3), s[0] ?? 0.3]
    : part.type === "cone" ? [s[0] ?? 0.5, h(s[1], 1), s[0] ?? 0.5]
    : part.type === "torus" ? [(s[0] ?? 0.5) + (s[1] ?? 0.15), (s[0] ?? 0.5) + (s[1] ?? 0.15), s[1] ?? 0.15]
    : [s[0] ?? 0.5, s[1] ?? 0.5, s[0] ?? 0.5];
  const sc = Array.isArray(part.scale) ? (part.scale as V3) : typeof part.scale === "number" ? [part.scale, part.scale, part.scale] : [1, 1, 1];
  return { center: [0, 0, 0], half: [half[0] * (sc[0] ?? 1), half[1] * (sc[1] ?? 1), half[2] * (sc[2] ?? 1)] };
}

/** The 8 corners of the part's own (oriented) box, in scene coordinates. */
function corners(part: Scene3DPart): V3[] {
  const L = localBox(part);
  if (!L) return [];
  const q = quatOf(part), p = (part.pos ?? [0, 0, 0]) as V3, out: V3[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const v = rotateVec(q, [L.center[0] + sx * L.half[0], L.center[1] + sy * L.half[1], L.center[2] + sz * L.half[2]]);
    out.push([v[0] + p[0], v[1] + p[1], v[2] + p[2]]);
  }
  return out;
}

const TRANSPARENT = new Set(["glass", "water", "ice"]);
const VIEW_DIRS: Record<string, V3> = { iso: [1, 0.72, 1.25], front: [0, 0.15, 1], side: [1, 0.15, 0], left: [-1, 0.15, 0], top: [0, 1, 0.001], back: [0, 0.15, -1], below: [0.3, -1, 0.4] };

/**
 * Checks that need what a part MEANS (labels, motion, enclosures, the view), not just its mesh. Each finding names the part and says what
 * to change. Things the renderer already handles (see-through enclosures, an end-on view) are "info" and never trigger a rebuild.
 */
function semanticIssues(spec: NonNullable<ReturnType<typeof normalizeScene3D>>, parts: PartInspection[]): InspectIssue[] {
  const issues: InspectIssue[] = [];
  const all = spec.parts ?? [];
  const byId = new Map(all.map((p) => [p.id, p]));
  const box = new Map(parts.map((m) => [m.id, m.bounds]));
  const size = (id: string) => { const b = box.get(id); return b ? Math.max(b[1][0] - b[0][0], b[1][1] - b[0][1], b[1][2] - b[0][2]) : 0; };
  const centre = (id: string): V3 | null => { const b = box.get(id); return b ? [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2, (b[0][2] + b[1][2]) / 2] : null; };
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const m of parts) if (m.bounds) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, m.bounds[0][k]!); hi[k] = Math.max(hi[k]!, m.bounds[1][k]!); }
  if (lo[0] === Infinity) return issues;
  const dims: V3 = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  const diag = Math.max(1e-6, Math.hypot(...dims));
  const isEnv = (p: Scene3DPart) => p.role === "ground" || p.type === "plane" || /^(ground|floor|sky|sea|water-surface|terrain)$/i.test(p.group ?? p.id);
  // Every shader except toon draws transparent or additive (membranes, glows, holograms): those parts never hide what is inside.
  const see = (p: Scene3DPart) => p.role === "enclosure" || (p.shader !== undefined && p.shader !== "toon") || TRANSPARENT.has(String(p.material ?? "")) || (typeof spec.materials?.[String(p.material)]?.opacity === "number" && spec.materials[String(p.material)]!.opacity! < 0.9);
  const within = (a: [V3, V3], b: [V3, V3], tol: number) => [0, 1, 2].every((k) => a[0][k]! >= b[0][k]! - tol && a[1][k]! <= b[1][k]! + tol);

  // 1. pokes-through: a part inside a hollow tube (casing, duct, glass) reaches through its wall.
  for (const H of all) {
    if (H.type !== "lathe" || !Array.isArray(H.points)) continue;
    const pts = H.points as Array<[number, number]>;
    const rOut = Math.max(...pts.map((q) => Math.abs(q[0]))), inner = pts.map((q) => Math.abs(q[0])).filter((r) => r > 1e-6);
    const rIn = inner.length ? Math.min(...inner) : 0;
    if (!rIn || rOut - rIn > 0.35 * rOut) continue; // not a thin wall
    const y0 = Math.min(...pts.map((q) => q[1])), y1 = Math.max(...pts.map((q) => q[1]));
    const qi = conj(quatOf(H)), hp = (H.pos ?? [0, 0, 0]) as V3;
    const local = (v: V3): V3 => rotateVec(qi, [v[0] - hp[0], v[1] - hp[1], v[2] - hp[2]]);
    const hits = new Map<string, { n: number; reach: number }>();
    for (const P of all) {
      if (P === H || isEnv(P)) continue;
      // a coaxial shell AROUND this one (a nacelle around a core casing) wraps it; it does not poke through it
      if (P.type === "lathe" && Array.isArray(P.points)) { const pr = (P.points as Array<[number, number]>).map((q) => Math.abs(q[0])).filter((r) => r > 1e-6); if (pr.length && Math.min(...pr) >= rOut * 0.95) continue; }
      const c = local((P.pos ?? [0, 0, 0]) as V3);
      if (Math.hypot(c[0], c[2]) >= rIn || c[1] < y0 || c[1] > y1) continue;
      const reach = Math.max(0, ...corners(P).map(local).filter((v) => v[1] >= y0 && v[1] <= y1).map((v) => Math.hypot(v[0], v[2])));
      if (reach > rOut * 1.05 + 0.01) { const g = P.group ?? P.id, h = hits.get(g); hits.set(g, { n: (h?.n ?? 0) + 1, reach: Math.max(h?.reach ?? 0, reach) }); }
    }
    for (const [g, h] of [...hits].slice(0, 4)) issues.push({ id: g, rule: "pokes-through", severity: "warn", message: `${h.n > 1 ? `${h.n} "${g}" parts poke` : `${g} pokes`} through the wall of ${H.id} (reaching radius ${h.reach.toFixed(2)}; the wall is at ${rOut.toFixed(2)}): make ${h.n > 1 ? "them" : "it"} shorter or ${H.id} wider` });
  }

  // 2. hidden-label: a labelled part sits entirely inside an opaque solid, so it cannot be seen or pointed at.
  const solids = all.filter((p) => !isEnv(p) && !see(p) && p.seeThrough !== false ? /^(box|sphere|cylinder|capsule|cone|mesh|sdf|extrude)$/.test(p.type) : false);
  const optOut = all.filter((p) => p.seeThrough === false && /^(box|sphere|cylinder|capsule|cone|mesh|sdf|extrude)$/.test(p.type));
  const labelled = all.filter((p) => p.label);
  for (const C of [...solids, ...optOut]) {
    const cb = box.get(C.id), CL = localBox(C);
    if (!cb || !CL) continue;
    // Inside the container's OWN (oriented) box, and the container is bulky: a thin rod's axis-aligned box swallows its neighbours.
    const hs = [...CL.half].sort((a, b) => a - b);
    if (hs[0]! < 0.15 * hs[2]!) continue;
    const qi = conj(quatOf(C)), cp = (C.pos ?? [0, 0, 0]) as V3, tol = 0.002 * diag;
    // The true shape, not its box: an airplane window on a round fuselage is inside the fuselage's box but outside the fuselage.
    const sdfFn = C.type === "sdf" && C.sdf ? compileSdf(C.sdf) : null;
    const insideShape = (v: V3): boolean => {
      const w = rotateVec(qi, [v[0] - cp[0], v[1] - cp[1], v[2] - cp[2]]);
      if (sdfFn) return sdfFn(w[0], w[1], w[2]) < 0;
      const u = [0, 1, 2].map((k) => (w[k]! - CL.center[k]!) / Math.max(1e-9, CL.half[k]! + tol)) as V3;
      switch (C.type) {
        case "sphere": return u[0] * u[0] + u[1] * u[1] + u[2] * u[2] <= 1;
        case "cylinder": return Math.hypot(u[0], u[2]) <= 1 && Math.abs(u[1]) <= 1;
        case "cone": return Math.abs(u[1]) <= 1 && Math.hypot(u[0], u[2]) <= (1 - u[1]) / 2;
        case "capsule": { const r = C.size?.[0] ?? 0.3, hl = (C.size?.[1] ?? 1) / 2, y = Math.max(-hl, Math.min(hl, w[1]!)); return Math.hypot(w[0]!, w[1]! - y, w[2]!) <= r + tol; }
        default: return [0, 1, 2].every((k) => Math.abs(u[k]!) <= 1);
      }
    };
    // Parts that travel (blood cells, particles on a path) pass through on purpose.
    const moving = (L: Scene3DPart) => !!L.anim && !/^(spin|swing|pulse|beat|bob)$/.test(L.anim.type);
    const inside = labelled.filter((L) => L !== C && !moving(L) && (L.group ?? L.id) !== (C.group ?? C.id) && box.get(L.id) && within(box.get(L.id)!, cb, 0.002 * diag) && corners(L).length > 0 && corners(L).every(insideShape));
    if (!inside.length) continue;
    const auto = !spec.recipe && C.seeThrough !== false && new Set(inside.map((L) => L.group ?? L.id)).size >= 2;
    issues.push({ id: C.id, rule: "hidden-label", severity: auto ? "info" : "warn", message: auto ? `${C.id} encloses ${inside.map((l) => l.id).slice(0, 4).join(", ")}: it is drawn see-through so they show` : `${inside.map((l) => l.id).slice(0, 4).join(", ")} ${inside.length === 1 ? "is" : "are"} completely inside ${C.id}, so ${inside.length === 1 ? "it" : "they"} cannot be seen: give ${C.id} role "enclosure" (drawn see-through), make it a shell, or move ${inside.length === 1 ? "it" : "them"} out` });
  }

  // 3. end-on-view: the default view looks straight down a long object.
  {
    const sorted = [...dims].sort((a, b) => b - a), li = dims.indexOf(sorted[0]!);
    const vName = spec.view ?? "iso", d = VIEW_DIRS[vName];
    if (d && sorted[0]! > 1.8 * Math.max(1e-6, sorted[1]!)) {
      const L = Math.hypot(...d);
      if (Math.abs(d[li]! / L) > Math.cos((35 * Math.PI) / 180)) issues.push({ id: "scene", rule: "end-on-view", severity: "info", message: `the "${vName}" view looks straight down the model's long ${"xyz"[li]} axis; it opens at iso instead (use view "end" to keep end-on)` });
    }
  }

  // 4. invisible-anchor: a label points at something too small to see.
  for (const L of labelled) if (size(L.id) > 0 && size(L.id) < diag / 300) issues.push({ id: L.id, rule: "invisible-anchor", severity: "warn", message: `${L.id} is labelled but is ${size(L.id).toFixed(3)} across in a scene ${diag.toFixed(1)} across: too small to see; make it bigger or label its parent` });

  // 5. self-spinning-copies: several copies each spin about their own middle (a fan that smears into a flower).
  {
    const sets = new Map<string, Scene3DPart[]>();
    for (const p of all) if (p.anim?.type === "spin" && !p.anim.pivot && !p.anim.inherited && (p.anim.axis as unknown) !== "self") { const k = p.group ?? p.id.replace(/[-_]?\d+$/, ""); (sets.get(k) ?? sets.set(k, []).get(k)!).push(p); }
    for (const [k, list] of sets) {
      if (list.length < 3) continue;
      const cs = list.map((p) => (p.pos ?? [0, 0, 0]) as V3);
      const spread = Math.max(...cs.flatMap((a) => cs.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]))));
      if (spread > 2 * Math.max(...list.map((p) => size(p.id)))) issues.push({ id: k, rule: "self-spinning-copies", severity: "warn", message: `${list.length} "${k}" parts each spin about their own centre, so they do not turn as one rotor: give them anim.pivot at the hub centre, or make them children of the hub and spin the hub` });
    }
  }

  // 6. far-pivot: a part turns about a point far away from it (it orbits instead of turning).
  for (const p of all) {
    const a = p.anim;
    if (!a || (a.type !== "spin" && a.type !== "swing") || !a.pivot || a.inherited) continue;
    const c = centre(p.id);
    if (!c) continue;
    const d = Math.hypot(c[0] - a.pivot[0]!, c[1] - a.pivot[1]!, c[2] - a.pivot[2]!);
    if (d > Math.max(4 * size(p.id), 0.5 * diag)) issues.push({ id: p.id, rule: "far-pivot", severity: "warn", message: `${p.id} ${a.type === "spin" ? "spins" : "swings"} about [${a.pivot.map((v) => +(+v).toFixed(2)).join(", ")}], ${d.toFixed(2)} away from it, so it sweeps through the scene: put the pivot on its axle or hinge` });
  }

  // 7. motion-conflict: a canned motion and the timeline both drive the same transform.
  for (const tr of spec.timeline?.tracks ?? []) {
    const rot = (tr.keys ?? []).some((k) => k.rot), pos = (tr.keys ?? []).some((k) => k.pos);
    for (const p of all) {
      if (p.id !== tr.target && p.group !== tr.target) continue;
      const a = p.anim;
      if (!a || a.inherited) continue;
      if ((rot && (a.type === "spin" || a.type === "swing")) || (pos && (a.type === "bob" || a.type === "orbit"))) issues.push({ id: p.id, rule: "motion-conflict", severity: "warn", message: `${p.id} has anim "${a.type}" and the timeline track for "${tr.target}" also ${rot ? "rotates" : "moves"} it: the two fight; keep one` });
    }
  }

  // 8. scale-ratio: one part is wildly out of scale with the rest (a units slip).
  {
    const sized = all.filter((p) => !isEnv(p)).map((p) => ({ p, s: size(p.id) })).filter((x) => x.s > 0);
    if (sized.length >= 5) {
      const med = [...sized].sort((a, b) => a.s - b.s)[Math.floor(sized.length / 2)]!.s;
      for (const x of sized) if (x.s > 30 * med && x.p.role !== "enclosure") issues.push({ id: x.p.id, rule: "scale-ratio", severity: "warn", message: `${x.p.id} is ${(x.s / med).toFixed(0)}x larger than a typical part (${x.s.toFixed(2)} vs ${med.toFixed(2)}): check its size` });
    }
  }
  return issues;
}

function measure(part: Scene3DPart): PartInspection {
  const base: PartInspection = { id: part.id, type: part.type, bounds: null };
  if ((part.type === "lathe" || part.type === "tube" || part.type === "stream" || part.type === "ribbon") && Array.isArray(part.points) && part.points.length > 1) {
    const L = localBox(part);
    if (L) {
      const q = quatOf(part), p = (part.pos ?? [0, 0, 0]) as V3;
      const ext: V3 = [0, 0, 0];
      for (let k = 0; k < 3; k++) { const col = rotateVec(q, [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0]); for (let j = 0; j < 3; j++) ext[j] = ext[j]! + Math.abs(col[j]!) * L.half[k]!; }
      const c = rotateVec(q, L.center);
      base.bounds = [[p[0] + c[0] - ext[0], p[1] + c[1] - ext[1], p[2] + c[2] - ext[2]], [p[0] + c[0] + ext[0], p[1] + c[1] + ext[1], p[2] + c[2] + ext[2]]];
      return base;
    }
  }
  if (part.type !== "sdf" || !part.sdf) {
    const s = part.size ?? [];
    const h = (v: number | undefined, d: number) => (typeof v === "number" ? v : d) / 2;
    const half: V3 =
      /^(pipe|spring|screw)$/.test(part.type) ? halfExtents(part)
      : part.type === "sphere" ? [s[0] ?? 0.5, s[0] ?? 0.5, s[0] ?? 0.5]
      : part.type === "box" || part.type === "mesh" ? [h((part.base?.size ?? s)[0], 1), h((part.base?.size ?? s)[1], 1), h((part.base?.size ?? s)[2], 1)]
      : part.type === "cylinder" ? [Math.max(s[0] ?? 0.4, s[1] ?? 0.4), h(s[2], 1), Math.max(s[0] ?? 0.4, s[1] ?? 0.4)]
      : part.type === "capsule" ? [s[0] ?? 0.3, (s[1] ?? 1) / 2 + (s[0] ?? 0.3), s[0] ?? 0.3]
      : part.type === "cone" ? [s[0] ?? 0.5, h(s[1], 1), s[0] ?? 0.5]
      : part.type === "torus" ? [(s[0] ?? 0.5) + (s[1] ?? 0.15), s[1] ?? 0.15, (s[0] ?? 0.5) + (s[1] ?? 0.15)]
      : [s[0] ?? 0.5, s[1] ?? 0.5, s[0] ?? 0.5];
    const sc: V3 = Array.isArray(part.scale) ? (part.scale as V3) : typeof part.scale === "number" ? [part.scale, part.scale, part.scale] : [1, 1, 1];
    const q = part.quat && part.quat.length === 4 ? part.quat : eulerToQuat((part.rot ?? [0, 0, 0]) as V3);
    // rotated AABB: the extent along each world axis is the sum of |R column| times the half sizes
    const ext: V3 = [0, 0, 0];
    (["x", "y", "z"] as const).forEach((_a, k) => { const e = [0, 0, 0] as V3; e[k] = 1; const col = rotateVec(q as [number, number, number, number], [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0]); void e; ext[0] += Math.abs(col[0]) * half[k]! * Math.abs(sc[k]!); ext[1] += Math.abs(col[1]) * half[k]! * Math.abs(sc[k]!); ext[2] += Math.abs(col[2]) * half[k]! * Math.abs(sc[k]!); });
    const p = (part.pos ?? [0, 0, 0]) as V3;
    base.bounds = [[p[0] - ext[0], p[1] - ext[1], p[2] - ext[2]], [p[0] + ext[0], p[1] + ext[1], p[2] + ext[2]]];
    return base;
  }
  const m = profileCut(part.sdf, part.res) ?? meshSdf(compileSdf(part.sdf), { res: 30, smooth: 0, extent: part.extent ?? 3 });
  const tri = m.indices.length / 3;
  base.triangles = tri;
  if (!tri) return { ...base, volume: 0, watertight: false, components: 0, holes: 0 };
  const P = m.positions, I = m.indices;
  // volume (divergence theorem), edge manifoldness, Euler characteristic per component
  let vol = 0;
  const edges = new Map<number, number>();
  const nV = P.length / 3;
  const parent = Int32Array.from({ length: nV }, (_, i) => i);
  const find = (a: number): number => { while (parent[a] !== a) { parent[a] = parent[parent[a]!]!; a = parent[a]!; } return a; };
  const used = new Uint8Array(nV);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t]!, b = I[t + 1]!, c = I[t + 2]!;
    const A = a * 3, B = b * 3, C = c * 3;
    vol += (P[A]! * (P[B + 1]! * P[C + 2]! - P[B + 2]! * P[C + 1]!) - P[A + 1]! * (P[B]! * P[C + 2]! - P[B + 2]! * P[C]!) + P[A + 2]! * (P[B]! * P[C + 1]! - P[B + 1]! * P[C]!)) / 6;
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) { const k = u < v ? u * nV + v : v * nV + u; edges.set(k, (edges.get(k) ?? 0) + 1); }
    used[a] = used[b] = used[c] = 1;
    parent[find(a)] = find(b); parent[find(b)] = find(c);
  }
  const roots = new Map<number, { v: number; e: number; f: number }>();
  const slot = (v: number) => { const r = find(v); let s = roots.get(r); if (!s) { s = { v: 0, e: 0, f: 0 }; roots.set(r, s); } return s; };
  for (let v = 0; v < nV; v++) if (used[v]) slot(v).v++;
  for (const k of edges.keys()) slot(Math.floor(k / nV)).e++;
  for (let t = 0; t < I.length; t += 3) slot(I[t]!).f++;
  let holes = 0;
  for (const s of roots.values()) holes += Math.max(0, Math.round((2 - (s.v - s.e + s.f)) / 2));
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < nV; v++) for (let k = 0; k < 3; k++) { const x = P[v * 3 + k]!; if (x < lo[k]!) lo[k] = x; if (x > hi[k]!) hi[k] = x; }
  const pos = (part.pos ?? [0, 0, 0]) as V3;
  return {
    ...base,
    bounds: [[lo[0] + pos[0], lo[1] + pos[1], lo[2] + pos[2]], [hi[0] + pos[0], hi[1] + pos[1], hi[2] + pos[2]]],
    volume: Math.round(vol * 1e4) / 1e4,
    watertight: [...edges.values()].every((c) => c === 2),
    components: roots.size,
    holes,
  };
}

/** Measure every part of a scene and flag geometry that is almost certainly not what was meant. */
/**
 * Orientation (a part turned 90 degrees the wrong way): a vehicle's wheels stand on edge with their axles horizontal. A wheel, tyre or rim
 * whose axle points straight up in a scene where several wheels stand near the ground is lying flat. Steering wheels, gears, flywheels,
 * turntables and anything spinning about a vertical axis on purpose are left alone.
 */
function orientationIssues(spec: NonNullable<ReturnType<typeof normalizeScene3D>>): InspectIssue[] {
  const out: InspectIssue[] = [];
  const WHEEL = /\b(wheel|wheels|tyre|tire|tyres|tires|rim|rims)\b/i, NOT = /\b(steering|gear|fly|turntable|ferris|potter|spinning|water|mill|roulette|helm)\b/i;
  const words = (p: Scene3DPart) => `${p.id} ${p.group ?? ""} ${p.label ?? ""} ${p.role ?? ""}`.replace(/[-_]/g, " ");
  const wheels = (spec.parts ?? []).filter((p) => /^(cylinder|torus|lathe|ring)$/.test(p.type) && (p.role === "wheel" || WHEEL.test(words(p))) && !NOT.test(words(p)));
  if (wheels.length < 2) return out;
  const axleOf = (p: Scene3DPart): V3 => { const q = (p.quat && p.quat.length === 4 ? p.quat : eulerToQuat((p.rot ?? [0, 0, 0]) as V3)) as [number, number, number, number]; return rotateVec(q, p.type === "torus" || p.type === "ring" ? [0, 0, 1] : [0, 1, 0]) as V3; };
  const minY = Math.min(...(spec.parts ?? []).map((p) => (Array.isArray(p.pos) ? (p.pos[1] as number) : 0)));
  const nearGround = wheels.filter((p) => Array.isArray(p.pos) && (p.pos[1] as number) - minY < 1.5 * Math.max(0.2, Number(p.size?.[0] ?? 0.4)));
  if (nearGround.length < 2) return out;
  for (const p of nearGround) {
    const a = axleOf(p);
    if (Math.abs(a[1]) > 0.8) out.push({ id: p.id, rule: "lying-wheel", severity: "warn", message: `${p.id} lies flat (its axle points straight up), so it cannot roll: stand it on edge with "axis":"z" (axle across the vehicle) or "axis":"x"` });
  }
  return out;
}

export function inspectScene(input: unknown): SceneInspection {
  const spec = normalizeScene3D(input);
  if (!spec?.parts) return { parts: [], bounds: null, issues: [] };
  const parts = spec.parts.slice(0, 160).map(measure);
  const issues: InspectIssue[] = [];
  for (const p of parts) {
    if (p.type === "sdf" && p.triangles === 0) issues.push({ id: p.id, rule: "empty-solid", severity: "error", message: `${p.id} produced no geometry (a subtract probably removed everything, or the operands do not overlap): check positions and sizes` });
    else if (p.type === "sdf" && p.watertight === false) issues.push({ id: p.id, rule: "not-watertight", severity: "warn", message: `${p.id} has an open surface` });
    else if (p.type === "sdf" && (p.components ?? 1) > 1) issues.push({ id: p.id, rule: "floating-pieces", severity: "warn", message: `${p.id} split into ${p.components} separate pieces (a cut may have severed it)` });
  }
  // Connectivity: parts whose boxes touch (within a small tolerance) form one object. A model that placed an arm or a shade in empty space
  // produces a second island; report the smaller one by name so it can be moved or parented.
  const boxed = parts.filter((p) => p.bounds && !/^(plane|ring)$/.test(p.type));
  if (boxed.length >= 3) {
    const diag = (() => { const a: V3 = [Infinity, Infinity, Infinity], b: V3 = [-Infinity, -Infinity, -Infinity]; for (const p of boxed) for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k]!, p.bounds![0][k]!); b[k] = Math.max(b[k]!, p.bounds![1][k]!); } return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); })();
    const tol = Math.max(0.02, diag * 0.025), uf = boxed.map((_, i) => i);
    const find = (i: number): number => (uf[i] === i ? i : (uf[i] = find(uf[i]!)));
    for (let i = 0; i < boxed.length; i++) for (let j = i + 1; j < boxed.length; j++) {
      const A = boxed[i]!.bounds!, B = boxed[j]!.bounds!;
      if ([0, 1, 2].every((k) => A[0][k]! - tol <= B[1][k]! && B[0][k]! - tol <= A[1][k]!)) uf[find(i)] = find(j);
    }
    const groups = new Map<number, PartInspection[]>();
    boxed.forEach((p, i) => { const r = find(i); (groups.get(r) ?? groups.set(r, []).get(r)!).push(p); });
    if (groups.size > 1) {
      const sorted = [...groups.values()].sort((a, b) => b.length - a.length);
      // A separate object that stands on the same ground (a person beside a bike) is fine; only islands hanging in the air are defects.
      const floorOf = (list: PartInspection[]) => Math.min(...list.map((p) => p.bounds![0][1]));
      const ground = Math.min(...sorted.map(floorOf));
      // A lone part or two beside the model is a piece that fell off (a lamp shade on the floor); a whole object standing there is not.
      const stray = sorted.slice(1).filter((list) => floorOf(list) > ground + tol || list.length <= 2).flat();
      if (stray.length && stray.length <= Math.max(6, boxed.length * 0.6)) issues.push({ id: stray[0]!.id, rule: "disconnected", severity: "warn", message: `${stray.map((p) => p.id).slice(0, 6).join(", ")} ${stray.length === 1 ? "is" : "are"} not touching the rest of the model (floating in space): move ${stray.length === 1 ? "it" : "them"} to meet the nearest part, or give ${stray.length === 1 ? "it" : "them"} a "parent" so the placement is relative to what it attaches to` });
    }
  }
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) if (p.bounds) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p.bounds[0][k]!); hi[k] = Math.max(hi[k]!, p.bounds[1][k]!); }
  const bounds: SceneInspection["bounds"] = lo[0] === Infinity ? null : [lo, hi];
  try { issues.push(...semanticIssues(spec, parts)); } catch { /* advisory */ }
  try { issues.push(...orientationIssues(spec)); } catch { /* advisory */ }
  if (bounds && Math.max(bounds[1][0] - bounds[0][0], bounds[1][1] - bounds[0][1], bounds[1][2] - bounds[0][2]) > 120) issues.push({ id: "scene", rule: "out-of-frame", severity: "warn", message: "the scene is enormous: check units (metres)" });
  return { parts, bounds, issues };
}

export interface Expectation {
  id: string;
  /** Exact number of through-holes (genus). */
  holes?: number;
  /** [min, max] volume. */
  volume?: [number, number];
  components?: number;
  watertight?: boolean;
}

/** Assertions for a loop: "the block has exactly 2 holes", "the bowl is hollow (volume under 1.5)". Returns the failures (empty = verified). */
export function verifyScene(input: unknown, expectations: Expectation[]): string[] {
  const inspection = inspectScene(input);
  const failures: string[] = [];
  for (const e of expectations.slice(0, 20)) {
    const p = inspection.parts.find((x) => x.id === e.id);
    if (!p) { failures.push(`${e.id}: no such part`); continue; }
    if (e.holes !== undefined && p.holes !== e.holes) failures.push(`${e.id}: expected ${e.holes} hole(s), found ${p.holes ?? "n/a (not a free-form solid)"}`);
    if (e.volume && (p.volume === undefined || p.volume < e.volume[0] || p.volume > e.volume[1])) failures.push(`${e.id}: volume ${p.volume ?? "n/a"} is outside [${e.volume[0]}, ${e.volume[1]}]`);
    if (e.components !== undefined && p.components !== e.components) failures.push(`${e.id}: expected ${e.components} piece(s), found ${p.components ?? "n/a"}`);
    if (e.watertight !== undefined && p.watertight !== e.watertight) failures.push(`${e.id}: watertight is ${p.watertight}`);
  }
  return failures;
}
