/**
 * The agent's geometric eyes. Pure (runs in Workers and Node): meshes every free-form solid with the same SDF kernel the renderer uses and measures it,
 * so a loop can check its own work without a browser: is the boolean empty, is the surface watertight, how many holes, how many separate pieces,
 * how big. Visual (screenshot) verification is a separate, browser-side step.
 */
import { worldBox } from "./frames.js";
import { boxOf } from "./anchors.js";
import { compileSdf, meshSdf, profileCut } from "./sdf.generated.js";
import { normalizeScene3D, type Scene3DPart } from "./spec.js";
import { eulerToQuat, rotateVec } from "./ops.js";
import { partSolid } from "./solids.generated.js";
import { buildBVH, raycast } from "./analysis.generated.js";

export interface PartInspection {
  id: string;
  type: string;
  /** World bounds of the transformed local box or sampled solid mesh. */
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
    | "empty-solid" | "not-watertight" | "floating-pieces" | "out-of-frame" | "disconnected" | "detached-child"
    | "pokes-through" | "hidden-label" | "end-on-view" | "invisible-anchor" | "self-spinning-copies" | "far-pivot" | "motion-conflict" | "scale-ratio" | "coincident-copies";
  /** error / warn: worth a repair round. info: worth knowing, never a reason to rebuild (it may well be what the author meant). */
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
function scaleOf(part: Scene3DPart): V3 {
  const s = part.scale ?? 1;
  return Array.isArray(s) ? s as V3 : [s,s,s];
}
function localBox(part: Scene3DPart): { center: V3; half: V3 } {
  const {c,h} = boxOf(part), sc = scaleOf(part);
  return {center: c.map((v,i) => v*sc[i]!) as V3, half: h.map((v,i) => v*Math.abs(sc[i]!)) as V3};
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

/** Radii (sorted) where a lathe profile crosses height y: its surface at that height. Half-open spans count a vertex once. */
function profileRadiiAt(pts: Array<[number, number]>, y: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const [r0, ya] = pts[i - 1]!, [r1, yb] = pts[i]!;
    if (ya === yb || y < Math.min(ya, yb) || y >= Math.max(ya, yb)) continue;
    out.push(Math.abs(r0 + (r1 - r0) * (y - ya) / (yb - ya)));
  }
  return out.sort((p, q) => p - q);
}

/** Distance from (r, y) to a lathe profile polyline, in the profile's own plane. */
function profileDistance(pts: Array<[number, number]>, r: number, y: number): number {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const ar = Math.abs(pts[i - 1]![0]), ay = pts[i - 1]![1], br = Math.abs(pts[i]![0]), by = pts[i]![1];
    const dr = br - ar, dy = by - ay, len = dr * dr + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((r - ar) * dr + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(r - (ar + t * dr), y - (ay + t * dy)));
  }
  return best;
}

const TRANSPARENT = new Set(["glass", "water", "ice"]);

/** The 26 directions to the faces, edges and corners of a cube around the part: every side a camera can orbit to. */
const SIGHT_DIRS: V3[] = [];
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) { const l = Math.hypot(x, y, z); SIGHT_DIRS.push([x / l, y / l, z / l]); }
const SIGHT_SEGMENTS = 16, SIGHT_SAMPLES = 96, SIGHT_TRIANGLES = 200_000;
/** Surface samples per part when testing whether it reaches through a lathe wall. */
const WALL_SAMPLES = 600;

/** Halton low-discrepancy value k in base b (deterministic, evenly spread). */
const halton = (k: number, b: number) => { let f = 1, r = 0; for (let i = k; i > 0; i = Math.floor(i / b)) { f /= b; r += f * (i % b); } return r; };

/** Points spread over a mesh's surface by area (a long rod is sampled along its length, not only at its end vertices). */
function surfacePoints(m: { p: number[]; i: number[] }, count: number): V3[] {
  const v = (k: number): V3 => [m.p[3 * k]!, m.p[3 * k + 1]!, m.p[3 * k + 2]!];
  const cum: number[] = [];
  let total = 0;
  for (let t = 0; t < m.i.length; t += 3) {
    const a = v(m.i[t]!), b = v(m.i[t + 1]!), c = v(m.i[t + 2]!), e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    total += Math.hypot(e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!) / 2;
    cum.push(total);
  }
  if (!(total > 0)) return [];
  const out: V3[] = [];
  for (let k = 0; k < count; k++) {
    const target = ((k + 0.5) / count) * total;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid]! < target) lo = mid + 1; else hi = mid; }
    let r1 = halton(k + 1, 2), r2 = halton(k + 1, 3);
    if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
    const a = v(m.i[3 * lo]!), b = v(m.i[3 * lo + 1]!), c = v(m.i[3 * lo + 2]!);
    out.push([0, 1, 2].map((d) => a[d]! + r1 * (b[d]! - a[d]!) + r2 * (c[d]! - a[d]!)) as V3);
  }
  return out;
}

type WorldMesh = { id: string; group: string; mesh: { p: number[]; i: number[] }; lo: V3; hi: V3; bvh?: ReturnType<typeof buildBVH> };

/** A part's solid in scene coordinates (its own mesh, scaled, turned and moved), or null for parts with no solid. */
function worldMesh(p: Scene3DPart): WorldMesh | null {
  let solid: { p: ArrayLike<number>; i: ArrayLike<number> } | null = null;
  try { solid = partSolid(p, { segments: SIGHT_SEGMENTS, quality: 1 }); } catch { return null; }
  if (!solid || !solid.i.length) return null;
  const q = quatOf(p), sc = scaleOf(p), at = (p.pos ?? [0, 0, 0]) as V3, out: number[] = [], lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < solid.p.length; k += 3) {
    const v = rotateVec(q, [solid.p[k]! * sc[0], solid.p[k + 1]! * sc[1], solid.p[k + 2]! * sc[2]]);
    for (let d = 0; d < 3; d++) { const w = v[d]! + at[d]!; out.push(w); lo[d] = Math.min(lo[d]!, w); hi[d] = Math.max(hi[d]!, w); }
  }
  return { id: p.id, group: p.group ?? p.id, mesh: { p: out, i: Array.from(solid.i) }, lo, hi };
}

/** Whether the ray o + t*dir (t > 0) enters an axis-aligned box. */
function rayMeetsBox(o: V3, dir: V3, lo: V3, hi: V3): boolean {
  let tmin = 0, tmax = Infinity;
  for (let d = 0; d < 3; d++) { const inv = 1 / (dir[d] || 1e-300); let t0 = (lo[d]! - o[d]!) * inv, t1 = (hi[d]! - o[d]!) * inv; if (t0 > t1) [t0, t1] = [t1, t0]; tmin = Math.max(tmin, t0); tmax = Math.min(tmax, t1); }
  return tmin <= tmax;
}

/** Motion that keeps a part where it is (turning, swinging, pulsing, bobbing): it is judged in its rest pose. Other motion travels. */
const IN_PLACE = /^(spin|swing|pulse|beat|bob)$/;

/**
 * Labelled parts that cannot be seen from any side: from sample points on the part's surface, a ray toward each of 26 directions is
 * blocked by an opaque part of another group. A part that moves (a turning blade, a sliding piston) is not counted as a cover. A part
 * that moves in place is judged where it rests; a part that travels may come into view, so it is not judged.
 */
function coveredParts(labelled: Scene3DPart[], opaque: Scene3DPart[], diag: number): InspectIssue[] {
  const still = (p: Scene3DPart) => !p.anim;
  const targets = labelled.filter((p) => !p.anim || IN_PLACE.test(p.anim.type));
  if (!targets.length) return [];
  const covers = opaque.filter(still).map(worldMesh).filter((m): m is WorldMesh => m !== null);
  if (covers.reduce((n, m) => n + m.mesh.i.length / 3, 0) > SIGHT_TRIANGLES) return [];
  const out: InspectIssue[] = [], eps = 1e-4 * diag;
  for (const L of targets) {
    const own = worldMesh(L);
    if (!own) continue;
    const group = L.group ?? L.id, others = covers.filter((c) => c.group !== group && c.id !== L.id);
    if (!others.length) continue;
    const blockers = new Set<string>();
    let seen = false;
    for (const s of surfacePoints(own.mesh, SIGHT_SAMPLES)) {
      if (seen) break;
      for (const dir of SIGHT_DIRS) {
        const o: V3 = [s[0] + dir[0] * eps, s[1] + dir[1] * eps, s[2] + dir[2] * eps];
        const hit = others.find((c) => rayMeetsBox(o, dir, c.lo, c.hi) && Number.isFinite(raycast((c.bvh ??= buildBVH(c.mesh)), o, dir)));
        if (!hit) { seen = true; break; }
        blockers.add(hit.id);
      }
    }
    if (seen) continue;
    const by = [...blockers].slice(0, 4);
    out.push({ id: L.id, rule: "hidden-label", severity: "warn", message: `${L.id} cannot be seen from any side: ${by.join(", ")} ${by.length === 1 ? "covers" : "cover"} it. Move it where it shows, open what covers it (a pipe or a lathe with an open profile is open, "shell" is sealed), or give ${by[0]} role "enclosure" (drawn see-through)` });
  }
  return out;
}
const VIEW_DIRS: Record<string, V3> = { iso: [1, 0.72, 1.25], front: [0, 0.15, 1], side: [1, 0.15, 0], left: [-1, 0.15, 0], top: [0, 1, 0.001], back: [0, 0.15, -1], below: [0.3, -1, 0.4] };

/**
 * Checks that need what a part MEANS (labels, motion, enclosures, the view), not just its mesh. Each finding names the part and says what
 * to change. Findings that may well be intended (an end-on view) are "info" and never trigger a rebuild.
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
  const isEnv = (p: Scene3DPart) => p.role === "ground" || p.type === "plane";
  // Every shader except toon draws transparent or additive (membranes, glows, holograms): those parts never hide what is inside.
  const see = (p: Scene3DPart) => p.seeThrough === true || p.role === "enclosure" || (p.shader !== undefined && p.shader !== "toon") || TRANSPARENT.has(String(p.material ?? "")) || (typeof spec.materials?.[String(p.material)]?.opacity === "number" && spec.materials[String(p.material)]!.opacity! < 0.9);
  const within = (a: [V3, V3], b: [V3, V3], tol: number) => [0, 1, 2].every((k) => a[0][k]! >= b[0][k]! - tol && a[1][k]! <= b[1][k]! + tol);

  // 1. pokes-through: a part in the air a thin-walled lathe encloses (a duct's bore, a cup, a glass casing) reaches out through its
  //    wall. Whether a point is in that air is read from the profile itself (even-odd), so a solid lathe (a tapered tower) is never a
  //    tube and a part set into it is left to the other rules. The reach is measured on the part's own surface, so a round part is not
  //    judged by the corners of its box.
  for (const H of all) {
    if (H.type !== "lathe" || !Array.isArray(H.points) || H.points.length < 2) continue;
    const pts = (H.points as Array<[number, number]>).filter((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]));
    if (pts.length < 2) continue;
    const rOut = Math.max(...pts.map((q) => Math.abs(q[0]))), radii = pts.map((q) => Math.abs(q[0])).filter((r) => r > 1e-6);
    const rIn = radii.length ? Math.min(...radii) : 0;
    // a container keeps close to one radius (a casing, a glass, a cup, a band); a hull, a dome or a canopy is a body, and what passes
    // through a body is fitted to it (fins, ribs), so only containers are tested
    if (!rIn || rOut - rIn > 0.35 * rOut) continue;
    const y0 = Math.min(...pts.map((q) => q[1])), y1 = Math.max(...pts.map((q) => q[1]));
    const a = pts[0]!, b = pts[pts.length - 1]!;
    // a profile that starts and ends on the axis (or on itself) bounds a solid; one left open is a sheet with air on both sides
    const closed = (Math.abs(a[0]) < 1e-6 && Math.abs(b[0]) < 1e-6) || (a[0] === b[0] && a[1] === b[1]);
    const inAir = (r: number, y: number) => { const out = profileRadiiAt(pts, y).filter((x) => x > r); return out.length > 0 && (!closed || out.length % 2 === 0); };
    const qi = conj(quatOf(H)), hp = (H.pos ?? [0, 0, 0]) as V3, sc = scaleOf(H);
    const local = (v: V3): V3 => { const w = rotateVec(qi, [v[0] - hp[0], v[1] - hp[1], v[2] - hp[2]]); return [w[0] / (sc[0] || 1), w[1] / (sc[1] || 1), w[2] / (sc[2] || 1)]; };
    const hits = new Map<string, { n: number; reach: number; wall: number }>();
    for (const P of all) {
      if (P === H || isEnv(P)) continue;
      // a coaxial shell AROUND this one (a nacelle around a core casing) wraps it; it does not poke through it
      if (P.type === "lathe" && Array.isArray(P.points)) { const pr = (P.points as Array<[number, number]>).map((q) => Math.abs(q[0])).filter((r) => r > 1e-6); if (pr.length && Math.min(...pr) >= rOut * 0.95) continue; }
      const c = local((P.pos ?? [0, 0, 0]) as V3);
      if (c[1] < y0 || c[1] > y1 || !inAir(Math.hypot(c[0], c[2]), c[1])) continue;
      const m = worldMesh(P), verts: V3[] = [];
      // its vertices, plus points spread over its faces: a surface can cross a thin wall between two vertices
      if (m) { for (let k = 0; k < m.mesh.p.length; k += 3) verts.push([m.mesh.p[k]!, m.mesh.p[k + 1]!, m.mesh.p[k + 2]!]); verts.push(...surfacePoints(m.mesh, WALL_SAMPLES)); }
      else verts.push(...corners(P));
      // a point reaches out when it is past the outer skin at its height AND clearly off the profile line itself: where the profile
      // runs nearly flat (a dome's crown, a balloon's base) a hair of height is a large change of radius, so height alone misleads
      const tol = 0.05 * rOut + 0.01;
      let reach = 0, wall = 0;
      for (const v of verts.map(local)) {
        if (v[1] < y0 || v[1] > y1) continue;
        const skin = profileRadiiAt(pts, v[1]).at(-1);
        const r = Math.hypot(v[0], v[2]);
        if (skin !== undefined && r > skin * 1.05 + 0.01 && profileDistance(pts, r, v[1]) > tol && r - skin > reach - wall) { reach = r; wall = skin; }
      }
      if (reach > 0) { const g = P.group ?? P.id, h = hits.get(g); hits.set(g, { n: (h?.n ?? 0) + 1, ...(h && h.reach - h.wall >= reach - wall ? { reach: h.reach, wall: h.wall } : { reach, wall }) }); }
    }
    for (const [g, h] of [...hits].slice(0, 4)) issues.push({ id: g, rule: "pokes-through", severity: "warn", message: `${h.n > 1 ? `${h.n} "${g}" parts poke` : `${g} pokes`} through the wall of ${H.id} (reaching radius ${h.reach.toFixed(2)}; the wall is at ${h.wall.toFixed(2)} there): make ${h.n > 1 ? "them" : "it"} shorter or ${H.id} wider` });
  }

  // 2. hidden-label: a labelled part sits entirely inside an opaque solid, so it cannot be seen or pointed at.
  const solids = all.filter((p) => !isEnv(p) && !see(p) && p.seeThrough !== false ? /^(box|sphere|cylinder|capsule|cone|mesh|sdf|extrude)$/.test(p.type) : false);
  const optOut = all.filter((p) => p.seeThrough === false && /^(box|sphere|cylinder|capsule|cone|mesh|sdf|extrude)$/.test(p.type));
  const labelled = all.filter((p) => p.label);
  const hiddenIds = new Set<string>();
  for (const C of [...solids, ...optOut]) {
    const cb = box.get(C.id), CL = localBox(C);
    if (!cb || !CL) continue;
    // Inside the container's OWN (oriented) box, and the container is bulky: a thin rod's axis-aligned box swallows its neighbours.
    const hs = [...CL.half].sort((a, b) => a - b);
    if (hs[0]! < 0.15 * hs[2]!) continue;
    const qi = conj(quatOf(C)), cp = (C.pos ?? [0, 0, 0]) as V3, tol = 0.002 * diag, sc = scaleOf(C);
    // The true shape, not its box: an airplane window on a round fuselage is inside the fuselage's box but outside the fuselage.
    const sdfFn = C.type === "sdf" && C.sdf ? compileSdf(C.sdf) : null;
    const insideShape = (v: V3): boolean => {
      const w = rotateVec(qi, [v[0] - cp[0], v[1] - cp[1], v[2] - cp[2]]);
      // the shape's own units: a field, a capsule's radius and an outline are written before the part's scale
      const o = [0, 1, 2].map((k) => w[k]! / (sc[k] || 1)) as V3;
      if (sdfFn) return sdfFn(o[0], o[1], o[2]) < 0;
      const u = [0, 1, 2].map((k) => (w[k]! - CL.center[k]!) / Math.max(1e-9, CL.half[k]! + tol)) as V3;
      switch (C.type) {
        case "sphere": return u[0] * u[0] + u[1] * u[1] + u[2] * u[2] <= 1;
        case "cylinder": return Math.hypot(u[0], u[2]) <= 1 && Math.abs(u[1]) <= 1;
        case "cone": return Math.abs(u[1]) <= 1 && Math.hypot(u[0], u[2]) <= (1 - u[1]) / 2;
        case "capsule": { const r = C.size?.[0] ?? 0.3, hl = (C.size?.[1] ?? 1) / 2, y = Math.max(-hl, Math.min(hl, o[1])); return Math.hypot(o[0], o[1] - y, o[2]) <= r + tol; }
        case "extrude": {
          // the outline itself (even-odd, holes included), across the depth; an SVG outline is measured by its box
          const outline = Array.isArray(C.points) && !C.svg ? (C.points as number[][]) : null;
          if (!outline || outline.length < 3) return [0, 1, 2].every((k) => Math.abs(u[k]!) <= 1);
          if (Math.abs(u[2]) > 1) return false;
          const crossings = (poly: number[][]) => { let odd = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i]!, b = poly[j]!; if ((a[1]! > o[1]) !== (b[1]! > o[1]) && o[0] < ((b[0]! - a[0]!) * (o[1] - a[1]!)) / (b[1]! - a[1]!) + a[0]!) odd = !odd; } return odd; };
          return [outline, ...((C.holes ?? []) as number[][][])].reduce((inside, poly) => (crossings(poly) ? !inside : inside), false);
        }
        default: return [0, 1, 2].every((k) => Math.abs(u[k]!) <= 1);
      }
    };
    // Parts that travel (blood cells, particles on a path) pass through on purpose.
    const moving = (L: Scene3DPart) => !!L.anim && !IN_PLACE.test(L.anim.type);
    const inside = labelled.filter((L) => L !== C && !moving(L) && (L.group ?? L.id) !== (C.group ?? C.id) && box.get(L.id) && within(box.get(L.id)!, cb, 0.002 * diag) && corners(L).length > 0 && corners(L).every(insideShape));
    if (!inside.length) continue;
    for (const l of inside) hiddenIds.add(l.id);
    issues.push({ id: C.id, rule: "hidden-label", severity: "warn", message: `${inside.map((l) => l.id).slice(0, 4).join(", ")} ${inside.length === 1 ? "is" : "are"} completely inside ${C.id}, so ${inside.length === 1 ? "it" : "they"} cannot be seen: give ${C.id} role "enclosure" (drawn see-through) or "seeThrough": true, or move ${inside.length === 1 ? "it" : "them"} out` });
  }

  // 2b. hidden-label by sight: a labelled part is covered when no straight line leaves its surface, in any of 26 directions, without passing
  // through an opaque part of another group. Nothing is assumed about the shapes: the real meshes are ray cast, so a lamp under a sealed
  // hood and a gear packed between two plates are found the same way as a part inside a box.
  issues.push(...coveredParts(all.filter((p) => p.label && !hiddenIds.has(p.id)), all.filter((p) => !isEnv(p) && !see(p) && p.seeThrough !== false), diag));

  // 3. end-on-view: the default view looks straight down a long object.
  {
    const sorted = [...dims].sort((a, b) => b - a), li = dims.indexOf(sorted[0]!);
    const vName = spec.view ?? "iso", d = VIEW_DIRS[vName];
    if (d && sorted[0]! > 1.8 * Math.max(1e-6, sorted[1]!)) {
      const L = Math.hypot(...d);
      if (Math.abs(d[li]! / L) > Math.cos((35 * Math.PI) / 180)) issues.push({ id: "scene", rule: "end-on-view", severity: "info", message: `the "${vName}" view looks straight down the model's long ${"xyz"[li]} axis, so most of it is hidden behind its own end; if that is not meant, use "iso" or "side"` });
    }
  }

  // 4. invisible-anchor: a label points at something too small to see.
  for (const L of labelled) if (size(L.id) > 0 && size(L.id) < diag / 300) issues.push({ id: L.id, rule: "invisible-anchor", severity: "warn", message: `${L.id} is labelled but is ${size(L.id).toFixed(3)} across in a scene ${diag.toFixed(1)} across: too small to see; make it bigger or label its parent` });

  // 5. self-spinning-copies: identical parts set out on a ring, each spinning about its own centre on the ring's axis (a fan that smears
  // into a flower). Grouped by shape and spin axis, never by name; "axis": "self" says each one really turns on its own axle.
  {
    const sets = new Map<string, Scene3DPart[]>();
    for (const p of all) {
      const a = p.anim;
      if (a?.type !== "spin" || a.pivot || a.inherited || (a.axis as unknown) === "self" || !Array.isArray(a.axisVec)) continue;
      const k = JSON.stringify([p.type, p.size ?? null, p.scale ?? null, (a.axisVec as number[]).map((v) => Math.round(v * 1e3))]);
      (sets.get(k) ?? sets.set(k, []).get(k)!).push(p);
    }
    for (const list of sets.values()) {
      if (list.length < 3) continue;
      const ax = list[0]!.anim!.axisVec as unknown as V3;
      const cs = list.map((p) => centre(p.id) ?? ((p.pos ?? [0, 0, 0]) as V3));
      const mid = [0, 1, 2].map((k) => cs.reduce((s, c) => s + c[k]!, 0) / cs.length) as V3;
      // centres in one plane across the spin axis, all at one distance from their mean: a ring about that axis
      const along = cs.map((c) => (c[0] - mid[0]) * ax[0] + (c[1] - mid[1]) * ax[1] + (c[2] - mid[2]) * ax[2]);
      const radii = cs.map((c, i) => { const d = [c[0] - mid[0], c[1] - mid[1], c[2] - mid[2]]; return Math.hypot(d[0]! - along[i]! * ax[0], d[1]! - along[i]! * ax[1], d[2]! - along[i]! * ax[2]); });
      const r = radii.reduce((s, v) => s + v, 0) / radii.length;
      const tol = 0.05 * Math.max(r, 1e-6);
      if (r < 1e-6 || along.some((v) => Math.abs(v) > tol) || radii.some((v) => Math.abs(v - r) > tol)) continue;
      const ids = list.map((p) => p.id);
      issues.push({ id: ids[0]!, rule: "self-spinning-copies", severity: "warn", message: `${ids.length} identical parts on a ring (${ids.slice(0, 3).join(", ")}${ids.length > 3 ? "..." : ""}) each spin about their own centre, so they do not turn as one rotor: give them one pivot at the ring centre [${mid.map((v) => +v.toFixed(3)).join(", ")}] (anim.pivot, or rig "turn" with "at"), or parent them to a spinning hub. If each really turns on its own axle, say "axis": "self".` });
    }
  }

  // 5b. coincident-copies: the same shape written twice in the same place (it flickers where the two surfaces fight). Parts a timeline
  // track moves apart are not coincident.
  {
    const tracked = new Set((spec.timeline?.tracks ?? []).map((t) => t.target));
    const seen = new Map<string, string>();
    for (const p of all) {
      if (tracked.has(p.id) || (p.group && tracked.has(p.group))) continue;
      // everything that shapes and places the part (any type: its points, sections, bands, vertices, sdf...), not what names or paints it
      const { id: _i, label: _l, desc: _d, group: _g, entity: _e, parent: _p, level: _v, material: _m, color: _c, shader: _s, role: _r, seeThrough: _t, base: _b, rot: _o, quat: _q, pos: _x, ...shape } = p;
      const r = (v: unknown): unknown => (typeof v === "number" ? Math.round(v * 1e4) : Array.isArray(v) ? v.map(r) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, x]) => [key, r(x)])) : v);
      const k = JSON.stringify([r(shape), r(p.pos ?? [0, 0, 0]), r(quatOf(p))]);
      const first = seen.get(k);
      if (first) issues.push({ id: p.id, rule: "coincident-copies", severity: "warn", message: `${p.id} is the same shape in the same place as ${first}, so the two surfaces flicker against each other: delete one, or move it where it belongs` });
      else seen.set(k, p.id);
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
  if (part.type !== "sdf" || !part.sdf) {
    const {lo, hi} = worldBox(part, { pos: (part.pos ?? [0,0,0]) as V3, quat: quatOf(part) });
    return {...base, bounds:[lo,hi]};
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
  const sc = scaleOf(part), rot = quatOf(part);
  for (let v = 0; v < nV; v++) {
    const pt = rotateVec(rot,[P[v*3]! * sc[0], P[v*3+1]! * sc[1], P[v*3+2]! * sc[2]]);
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!,pt[k]!); hi[k] = Math.max(hi[k]!,pt[k]!); }
  }
  vol *= Math.abs(sc[0]*sc[1]*sc[2]);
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

/** Measure every part of a scene and report measured facts about its geometry (diagnostics only: nothing is moved). */
export function inspectScene(input: unknown): SceneInspection {
  const spec = normalizeScene3D(input);
  if (!spec?.parts) return { parts: [], bounds: null, issues: [] };
  const parts = spec.parts.map(measure);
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
    // A declared child that meets nothing of its parent's assembly: the hierarchy says they are one object, the geometry says they are
    // apart (often a scene written in scene coordinates without "space": "world", read as offsets). Parts that move on their own path
    // (orbit, a timeline path) and arrows are placed apart on purpose.
    {
      const at = new Map(boxed.map((p, i) => [p.id, i]));
      const byId = new Map((spec.parts ?? []).map((p) => [p.id, p]));
      const pathed = new Set((spec.timeline?.tracks ?? []).filter((t) => t.path).map((t) => t.target));
      const free = (id: string) => { const q = byId.get(id); return !q || q.type === "arrow" || q.anim?.type === "orbit" || pathed.has(id) || (!!q.group && pathed.has(q.group)); };
      const apart = boxed.filter((p) => { const q = byId.get(p.id), j = q?.parent ? at.get(q.parent) : undefined; return j !== undefined && !free(p.id) && find(at.get(p.id)!) !== find(j); });
      if (apart.length) {
        const ids = apart.map((p) => p.id), parents = [...new Set(apart.map((p) => byId.get(p.id)!.parent!))];
        issues.push({ id: ids[0]!, rule: "detached-child", severity: "warn", message: `${ids.slice(0, 6).join(", ")}${ids.length > 6 ? ` and ${ids.length - 6} more` : ""} ${ids.length === 1 ? "is a child" : "are children"} of ${parents.slice(0, 4).join(", ")} but ${ids.length === 1 ? "does" : "do"} not touch ${parents.length === 1 ? "it" : "them"} or anything attached to ${parents.length === 1 ? "it" : "them"}: move ${ids.length === 1 ? "it" : "them"} to meet the parent. If the numbers were written as scene positions, declare it for the whole scene: "space":"world" at the top of a new scene, or the patch {"op":"scene","set":{"space":"world"}} (otherwise a child's pos is an offset from its parent).` });
      }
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
