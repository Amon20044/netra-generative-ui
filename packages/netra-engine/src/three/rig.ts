/**
 * MOTION LANGUAGE ("rig"): how a scene says what moves, in the words an engineer uses, without trigonometry.
 *
 * A scene lists its moving assemblies once, each with the KIND of joint that moves it:
 *   {"turn":"fan","axis":"x","at":"@shaft.center","speed":3}         turns without end about an axle (rotor, wheel, propeller, drum, planet spin)
 *   {"swing":"door","at":"@door.left","axis":"y","range":[0,80]}      turns back and forth within limits (door, lid, lever, wing flap, jaw, pendulum)
 *   {"slide":"piston","dir":"y","range":[0,0.4],"speed":3}            moves back and forth along a line (piston, drawer, valve, plunger, press)
 *   {"orbit":"moon","around":"@earth.center","axis":"y","speed":0.5}  circles another body, keeping its distance (planet, electron, satellite)
 *   {"pulse":"heart","kind":"beat"}                                   swells and relaxes in place (heart, lungs, a breathing creature, a glow)
 *   {"follow":"gear-b","of":"gear-a"}                                 driven by another rig at a ratio (meshing gears: -teeth ratio; belts: +radius ratio)
 *
 * The target is a part id, a group, an entity path ("lift/platform") or a prefix ending in * ("blade-*"). Everything attached to it (its
 * children, their children) moves with it as one rigid body: a fan is ONE "turn" on the hub's group, never one per blade.
 * "at" is a point: an anchor "@id.anchor" or [x,y,z]. "axis" is "x" | "-y" | [x,y,z] | "self" (the part's own main axis). Both have
 * measured defaults: copies on a circle turn about the circle's centre and normal; a hinge named by an edge ("@lid.back-top") swings about
 * that edge. "stagger" (a fraction of one cycle) offsets repeated members so they move in sequence (pistons firing, legs walking).
 *
 * `applyRig` turns this into the engine's own per-part motion (spin / swing / slide / orbit / pulse / beat with world axes and pivots).
 * `fixRotors` repairs the motion models write by hand when they do not use a rig: blades that spin each about their own middle, blades that
 * spin about their own long axis, blades that ignore the hub they hang on, and loose blades that stay still beside a spinning hub.
 */
import { anchorPoint, boxOf, halfExtents, mainAxis, parseAxis, parseRef, worldFrames, type V3 } from "./anchors.js";
import { eulerToQuat, rotateVec } from "./ops.js";
import { noteRepair } from "./repairs.js";
import type { Scene3DAnim, Scene3DPart } from "./spec.js";

export const RIG_VERBS = ["turn", "swing", "slide", "orbit", "pulse", "follow"] as const;
export type RigVerb = (typeof RIG_VERBS)[number];

export interface RigEntry {
  verb: RigVerb;
  target: string;
  axis?: string | V3;
  at?: string | V3;
  speed?: number;
  range?: [number, number];
  stagger?: number;
  of?: string;
  ratio?: number;
  kind?: "beat" | "breathe";
  amp?: number;
}

const ALIASES: Record<string, RigVerb> = {
  turn: "turn", spin: "turn", rotate: "turn", rotor: "turn", axle: "turn", wheel: "turn", revolve: "turn",
  swing: "swing", hinge: "swing", flap: "swing", rock: "swing", tilt: "swing", oscillate: "swing", nod: "swing", open: "swing",
  slide: "slide", slider: "slide", piston: "slide", reciprocate: "slide", translate: "slide", push: "slide", lift: "slide",
  orbit: "orbit", circle: "orbit", around: "orbit",
  pulse: "pulse", beat: "pulse", breathe: "pulse", throb: "pulse", pump: "pulse",
  follow: "follow", gear: "follow", mesh: "follow", driven: "follow", belt: "follow",
};

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const rv = (v: V3): V3 => [r4(v[0]), r4(v[1]), r4(v[2])];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (v: V3) => Math.hypot(v[0], v[1], v[2]);
const norm = (v: V3): V3 => { const l = len(v); return l < 1e-9 ? [0, 1, 0] : [v[0] / l, v[1] / l, v[2] / l]; };
const num = (v: unknown, lo: number, hi: number): number | undefined => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined);
const vec3 = (v: unknown): V3 | undefined => (Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every((x) => typeof x === "number" && Number.isFinite(x)) ? ([v[0], v[1], v[2]] as V3) : undefined);
const quatOf = (p: Scene3DPart) => (p.quat && p.quat.length === 4 ? (p.quat as [number, number, number, number]) : eulerToQuat((p.rot ?? [0, 0, 0]) as V3));
const shapeOf = (p: Scene3DPart): string => (p.type === "sdf" || p.type === "mesh" ? (p.base?.type ?? p.type) : p.type);
/** The world direction of a part's own main axis (a wheel's axle, a blade's length). */
const selfAxis = (p: Scene3DPart): V3 => norm(rotateVec(quatOf(p), mainAxis(shapeOf(p))));
const posOf = (p: Scene3DPart): V3 => (vec3(p.pos) ?? [0, 0, 0]);
const sizeOf = (p: Scene3DPart): number => { const h = halfExtents(p), s = typeof p.scale === "number" ? Math.abs(p.scale) : Array.isArray(p.scale) ? Math.max(...(p.scale as number[]).map(Math.abs)) : 1; return 2 * Math.max(...h) * s; };

/**
 * The orthonormal frame the engine uses for an orbit about `axis` (it must match engine.js `orbitFrame`): u is perpendicular to the axis,
 * w = axis × u. An orbit's phase is the angle from u toward w.
 */
export function orbitFrame(axis: V3): { u: V3; w: V3 } {
  const ref: V3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm(cross(ref, axis));
  return { u, w: cross(axis, u) };
}

/** Parse the authored rig list. Unknown verbs and entries without a target are reported and dropped. */
export function normalizeRig(raw: unknown): RigEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: RigEntry[] = [];
  for (const item of raw.slice(0, 24)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const o = item as Record<string, unknown>;
    let verb: RigVerb | undefined, target: string | undefined;
    // {"turn":"fan"} (verb as key) or {"verb":"turn","target":"fan"} / {"type":"spin","of":"fan"}
    for (const [k, v] of Object.entries(o)) {
      const alias = ALIASES[k.toLowerCase()];
      if (alias && (typeof v === "string" || Array.isArray(v))) { verb = alias; target = Array.isArray(v) ? v.filter((x) => typeof x === "string").join(",") : v; break; }
    }
    if (!verb) {
      const named = typeof o.verb === "string" ? o.verb : typeof o.type === "string" ? o.type : typeof o.joint === "string" ? o.joint : "";
      verb = ALIASES[named.toLowerCase()];
      const t = o.target ?? o.part ?? o.group ?? (verb === "follow" ? undefined : o.of);
      target = typeof t === "string" ? t : Array.isArray(t) ? t.filter((x) => typeof x === "string").join(",") : undefined;
      if (o.kind === undefined && (named === "beat" || named === "breathe")) o.kind = named;
    }
    if (!verb || !target || !target.trim()) { noteRepair({ kind: "lost", message: `a rig entry needs a joint kind (${RIG_VERBS.join(", ")}) and a target: ${JSON.stringify(item).slice(0, 80)} was skipped` }); continue; }
    const e: RigEntry = { verb, target: target.trim().slice(0, 120) };
    const axis = typeof o.axis === "string" ? o.axis.trim().toLowerCase() : vec3(o.axis) ?? (typeof o.dir === "string" ? o.dir.trim().toLowerCase() : vec3(o.dir));
    if (axis !== undefined) e.axis = axis as string | V3;
    const at = o.at ?? o.pivot ?? o.around ?? o.center;
    if (typeof at === "string" || vec3(at)) e.at = (typeof at === "string" ? at : vec3(at)) as string | V3;
    const speed = num(o.speed, -20, 20); if (speed !== undefined) e.speed = speed;
    if (Array.isArray(o.range) && o.range.length >= 2) { const a = num(o.range[0], -360, 360), b = num(o.range[1], -360, 360); if (a !== undefined && b !== undefined && a !== b) e.range = [a, b]; }
    else if (num(o.travel, -20, 20) !== undefined) e.range = [0, num(o.travel, -20, 20)!];
    else if (num(o.angle, -360, 360) !== undefined && verb === "swing") e.range = [0, num(o.angle, -360, 360)!];
    const stagger = num(o.stagger, -1, 1); if (stagger) e.stagger = stagger;
    if (typeof o.of === "string" && verb === "follow") e.of = o.of.trim();
    const ratio = num(o.ratio, -50, 50); if (ratio) e.ratio = ratio;
    if (o.kind === "beat" || o.kind === "breathe") e.kind = o.kind;
    const amp = num(o.amp, 0, 2); if (amp !== undefined) e.amp = amp;
    out.push(e);
  }
  return out;
}

/** Circle test: do these points sit evenly on one circle? Returns its centre and unit normal (about `axis` when given). */
function circleOf(P: V3[], axis?: V3): { c: V3; n: V3; r: number } | null {
  if (P.length < 3) return null;
  const c = [0, 1, 2].map((k) => P.reduce((s, v) => s + v[k]!, 0) / P.length) as V3;
  let n = axis;
  if (!n) {
    // best-fit normal: the largest cross product of offsets from the centre (Newell-style, robust to ordering)
    let best: V3 = [0, 0, 0];
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
      const x = cross(sub(P[i]!, c), sub(P[j]!, c));
      if (dot(x, best) < 0) { best = sub(best, x); } else best = add(best, x);
    }
    if (len(best) < 1e-6) return null;
    n = norm(best);
    // canonical sign: the largest component positive, so a fitted axis matches what a person would write ("x", not "-x")
    const k = [0, 1, 2].reduce((m, i) => (Math.abs(n![i]!) > Math.abs(n![m]!) ? i : m), 0);
    if (n[k]! < 0) n = mul(n, -1);
  }
  const off = P.map((v) => sub(v, c));
  const along = off.map((o) => dot(o, n!));
  const radial = off.map((o, i) => len(sub(o, mul(n!, along[i]!))));
  const lo = Math.min(...radial), hi = Math.max(...radial), mean = radial.reduce((s, r) => s + r, 0) / radial.length;
  if (lo < 0.03 || hi / lo > 1.15 || Math.max(...along.map(Math.abs)) > 0.15 * mean + 0.02) return null;
  return { c, n, r: mean };
}

/** A readable name for a set of copies in reports: their group, or the id with its number dropped. */
const stemOf = (p: Scene3DPart) => p.group ?? p.id.replace(/[-_]?\d+$/, "");
/**
 * Copies are found by WHAT they are, never by what they are called: the same shape, size, profile and modifiers (and the same parent),
 * so "blade-1", "fanBladeA" and "x7" are one set when they are the same blade.
 */
const shapeKey = (p: Scene3DPart): string => {
  const r = (v: unknown): unknown => (typeof v === "number" ? Math.round(v * 1000) / 1000 : Array.isArray(v) ? v.map(r) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, r(x)])) : v);
  return JSON.stringify([shapeOf(p), r(p.size ?? null), r(p.points ?? null), r(p.stations ?? null), r(p.modifiers ?? null), r(p.scale ?? null), p.parent ?? ""]);
};

interface Ctx { parts: Scene3DPart[]; byId: Map<string, Scene3DPart>; kids: Map<string, string[]>; frames: ReturnType<typeof worldFrames> }

function context(parts: Scene3DPart[]): Ctx {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const kids = new Map<string, string[]>();
  for (const p of parts) if (p.parent && byId.has(p.parent)) (kids.get(p.parent) ?? kids.set(p.parent, []).get(p.parent)!).push(p.id);
  return { parts, byId, kids, frames: worldFrames(parts, new Set(), true) };
}

/** The parts a target names (roots), and everything attached below them (members, roots first). */
function select(ctx: Ctx, target: string): { roots: Scene3DPart[]; members: Scene3DPart[] } {
  const names = target.split(",").map((s) => s.trim().replace(/^@/, "").toLowerCase()).filter(Boolean);
  const roots = ctx.parts.filter((p) => names.some((n) => {
    if (n.endsWith("*")) { const pre = n.slice(0, -1); return p.id.startsWith(pre) || (p.group ?? "").startsWith(pre); }
    return p.id === n || p.group === n || p.entity === n || (p.entity ?? "").startsWith(`${n}/`);
  }));
  // a named part that hangs on another named part is not a second driver: it rides on its ancestor (blades in the hub's group)
  const named = new Set(roots.map((p) => p.id));
  const under = (p: Scene3DPart) => { let cur = p.parent, g = 0; while (cur && g++ < 64) { if (named.has(cur)) return true; cur = ctx.byId.get(cur)?.parent; } return false; };
  const top = roots.filter((p) => !under(p));
  const seen = new Set(top.map((p) => p.id)), members = [...top];
  for (let i = 0; i < members.length; i++) for (const k of ctx.kids.get(members[i]!.id) ?? []) if (!seen.has(k)) { seen.add(k); members.push(ctx.byId.get(k)!); }
  return { roots: top, members };
}

function pointOf(ctx: Ctx, at: string | V3 | undefined): V3 | null {
  if (at === undefined) return null;
  if (Array.isArray(at)) return at;
  const ref = parseRef(at);
  const p = ref && ctx.byId.get(ref.id), f = ref && ctx.frames.get(ref.id);
  if (!ref || !p || !f) return null;
  return add(anchorPoint(p, f, ref.anchor), ref.offset);
}

/** A hinge named by an edge ("@lid.back-top") swings about that edge: the axis is the part's own axis the two faces do not name. */
function edgeAxis(ctx: Ctx, at: string | V3 | undefined): V3 | null {
  if (typeof at !== "string") return null;
  const ref = parseRef(at), p = ref && ctx.byId.get(ref.id);
  if (!ref || !p) return null;
  const words = ref.anchor.split("-"), axes = new Set<number>(words.map((w) => (w === "left" || w === "right" ? 0 : w === "top" || w === "bottom" ? 1 : w === "front" || w === "back" ? 2 : -1)));
  axes.delete(-1);
  if (axes.size !== 2) return null;
  const k = [0, 1, 2].find((i) => !axes.has(i))!;
  const local: V3 = [0, 0, 0]; local[k] = 1;
  return norm(rotateVec(quatOf(p), local));
}

function axisOf(ctx: Ctx, e: RigEntry, roots: Scene3DPart[]): V3 | null {
  if (e.axis === "self") return roots[0] ? selfAxis(roots[0]) : null;
  if (e.axis !== undefined) return parseAxis(e.axis);
  if (e.verb === "swing") return edgeAxis(ctx, e.at) ?? (roots[0] ? selfAxis(roots[0]) : null);
  if (e.verb === "turn") {
    const ring = circleOf(roots.map(posOf));
    if (ring && roots.every((p) => Math.abs(dot(selfAxis(p), ring.n)) < 0.95)) return ring.n;
    return roots[0] ? selfAxis(roots[0]) : null;
  }
  if (e.verb === "slide") return roots[0] ? selfAxis(roots[0]) : [0, 1, 0];
  return [0, 1, 0];
}

/** The world centre of a part's own box (a loft's or mesh's box is not centred on its origin). */
function centreOfPart(p: Scene3DPart): V3 {
  const { c } = boxOf(p), q = quatOf(p), s = typeof p.scale === "number" ? [p.scale, p.scale, p.scale] : Array.isArray(p.scale) ? (p.scale as number[]) : [1, 1, 1];
  return add(posOf(p), rotateVec(q, [c[0] * (s[0] ?? 1), c[1] * (s[1] ?? 1), c[2] * (s[2] ?? 1)]));
}

/**
 * Are these bodies one rotor about `axis`? Yes when one of them is a hub on the axis line through their centroid, or when their centres
 * lie round a circle whose normal is the axis (blades, buckets, spokes). Four wheels (a rectangle in the ground plane, axis across it) are not.
 */
function aroundAxis(roots: Scene3DPart[], axis: V3): boolean {
  // bodies round about their own axis, that axis along the turn (wheels, fan hubs, gears, discs): each turns on its own axle wherever
  // they stand (four wheels, four fans, planet gears), however neatly they ring a centre
  const ROUND = /^(cylinder|cone|torus|lathe|sphere|gear|ring|pipe|capsule|spring|screw)$/;
  if (roots.every((p) => ROUND.test(p.type) && Math.abs(dot(selfAxis(p), axis)) > 0.98)) {
    const P0 = roots.map(centreOfPart), c0 = [0, 1, 2].map((k) => P0.reduce((s, v) => s + v[k]!, 0) / P0.length) as V3;
    const off = (v: V3) => { const d = sub(v, c0); return len(sub(d, mul(axis, dot(d, axis)))); };
    return roots.every((p, i) => off(P0[i]!) < 0.25 * sizeOf(p) + 0.02); // coaxial: one axle anyway
  }
  const P = roots.map(centreOfPart), c = [0, 1, 2].map((k) => P.reduce((s, v) => s + v[k]!, 0) / P.length) as V3;
  const offAxis = (v: V3) => { const d = sub(v, c); return len(sub(d, mul(axis, dot(d, axis)))); };
  // all on the axis line already (a shaft, its gear and its disc): one pivot on that line is each one's own axle
  if (roots.every((p, i) => offAxis(P[i]!) < 0.25 * sizeOf(p) + 0.02)) return true;
  if (roots.some((p, i) => offAxis(P[i]!) < 0.25 * sizeOf(p) + 0.02)) return true; // a hub among them
  const ring = circleOf(P);
  return !!ring && Math.abs(dot(ring.n, axis)) > 0.95;
}

/** The centre of a rigid group: a hub on the axis if there is one, else the centroid of the roots. */
function centreOf(roots: Scene3DPart[], axis: V3 | null): V3 {
  const P = roots.map(posOf), c = [0, 1, 2].map((k) => P.reduce((s, v) => s + v[k]!, 0) / Math.max(1, P.length)) as V3;
  if (!axis || roots.length < 2) return c;
  const hub = roots.find((p) => { const d = sub(posOf(p), c); return len(sub(d, mul(axis, dot(d, axis)))) < 0.25 * sizeOf(p) + 0.02; });
  return hub ? posOf(hub) : c;
}

/** Turn the authored rig into per-part engine motion. Parts are in world space (after the hierarchy pass). */
export function applyRig(parts: Scene3DPart[], rig: RigEntry[]): Scene3DPart[] {
  if (!rig.length) return parts;
  const ctx = context(parts);
  const anims = new Map<string, Scene3DAnim>();
  const owner = new Map<string, number>(); // which rig entry set a part's motion (a more specific later entry wins over a whole assembly)
  const driverOf = new Map<string, { speed: number; axis: V3; verb: RigVerb; amp?: number }>();
  const ordered = rig.map((e, i) => ({ e, i })).sort((a, b) => Number(a.e.verb === "follow") - Number(b.e.verb === "follow"));
  for (const { e, i } of ordered) {
    const { roots, members } = select(ctx, e.target);
    if (!roots.length) { noteRepair({ kind: "lost", message: `rig ${e.verb} "${e.target}": no part, group or entity has that name, so nothing moves there` }); continue; }
    let verb = e.verb, speed = e.speed, axis = axisOf(ctx, e, roots), pivot = pointOf(ctx, e.at);
    if (e.at !== undefined && !pivot) noteRepair({ kind: "lost", id: roots[0]!.id, message: `rig ${e.verb} "${e.target}": "${String(e.at)}" is not a point or an anchor of a placed part; its centre was used` });
    let amp = e.amp;
    if (verb === "follow") {
      const src = e.of ? driverOf.get(e.of) ?? (() => { const s = select(ctx, e.of!).roots[0]; return s && driverOf.get(s.id); })() : undefined;
      if (!src) { noteRepair({ kind: "lost", id: roots[0]!.id, message: `rig follow "${e.target}": "${e.of ?? ""}" is not rigged yet (rig the driver with turn or swing first)` }); continue; }
      const a = select(ctx, e.of!).roots[0], b = roots[0]!;
      const teeth = (p?: Scene3DPart) => (p && p.type === "gear" ? Number(p.size?.[2]) || 0 : 0);
      const radius = (p?: Scene3DPart) => (p ? halfExtents(p)[0] : 0);
      const ratio = e.ratio ?? (teeth(a) && teeth(b) ? -teeth(a) / teeth(b) : radius(a) && radius(b) ? -radius(a) / radius(b) : -1);
      verb = src.verb === "swing" ? "swing" : "turn";
      speed = src.verb === "swing" ? src.speed : src.speed * ratio;
      if (src.verb === "swing") amp = (src.amp ?? 30) * Math.abs(ratio);
      if (e.axis === undefined) axis = src.verb === "turn" && b.type !== "gear" ? src.axis : selfAxis(b);
    }
    if (!axis) continue;
    const ring = verb === "turn" || verb === "orbit" ? null : circleOf(roots.map(posOf), axis);
    if (!pivot) pivot = verb === "orbit" ? [0, 0, 0] : centreOf(roots, verb === "turn" || verb === "swing" ? axis : null);
    // Several SEPARATE bodies named at once ("wheel-*": four wheels) each turn on their own axle, exactly as if rigged one by one. They
    // share one pivot only when they are one rotor: arranged round the turn axis (blades round a hub) or carried by a hub on it.
    const separate = (verb === "turn" || verb === "swing") && e.at === undefined && roots.length > 1 && !aroundAxis(roots, axis);
    const pivotOf = (root: Scene3DPart | undefined): V3 => (separate && root ? centreOfPart(root) : pivot!);
    // members in a stable order (round the circle when they are copies on one), for stagger
    const order = ring ? [...roots].sort((p, q) => { const { u, w } = orbitFrame(ring.n); const ang = (v: V3) => Math.atan2(dot(sub(v, ring.c), w), dot(sub(v, ring.c), u)); return ang(posOf(p)) - ang(posOf(q)); }) : roots;
    const phaseOf = (root: Scene3DPart | undefined, cycle: number) => (e.stagger && root ? order.indexOf(root) * e.stagger * cycle : 0);
    const rootOf = (m: Scene3DPart): Scene3DPart | undefined => { let cur: Scene3DPart | undefined = m, g = 0; while (cur && g++ < 64) { if (roots.includes(cur)) return cur; cur = cur.parent ? ctx.byId.get(cur.parent) : undefined; } return undefined; };
    const ax = rv(axis);
    for (const m of members) {
      if ((owner.get(m.id) ?? -1) > i && roots.includes(m) === false) continue;
      const inherited = !roots.includes(m) ? { inherited: true } : {};
      const root = rootOf(m);
      let a: Scene3DAnim;
      if (verb === "turn") a = { type: "spin", axis: ax, axisVec: ax, pivot: rv(pivotOf(root)), speed: speed ?? 1.5, phase: 0, ...inherited };
      else if (verb === "swing") {
        const [lo, hi] = e.range ?? [-(amp ?? 30), amp ?? 30];
        a = { type: "swing", axis: ax, axisVec: ax, pivot: rv(pivotOf(root)), amp: r4(Math.abs(hi - lo) / 2), bias: r4((hi + lo) / 2), speed: speed ?? 1.2, phase: r4(phaseOf(root, 2 * Math.PI)), ...inherited } as Scene3DAnim;
      } else if (verb === "slide") {
        const reach = 0.5 * sizeOf(roots[0]!);
        const [lo, hi] = e.range ?? [0, Math.max(0.2, reach)];
        a = { type: "slide", axis: ax, axisVec: ax, amp: r4(Math.abs(hi - lo) / 2), bias: r4((hi + lo) / 2), speed: speed ?? 2, phase: r4(phaseOf(root, 2 * Math.PI)), ...inherited } as Scene3DAnim;
      } else if (verb === "orbit") {
        const d = sub(posOf(m), pivot), along = dot(d, axis), r = sub(d, mul(axis, along)), { u, w } = orbitFrame(axis);
        a = { type: "orbit", axisVec: ax, center: rv(add(pivot, mul(axis, along))), radius: r4(len(r)), phase: r4(Math.atan2(dot(r, w), dot(r, u))), speed: speed ?? 0.5, ...inherited } as Scene3DAnim;
      } else {
        // pulse: each member swells about its own centre (only the named parts, not what hangs on them)
        if (!roots.includes(m)) continue;
        a = e.kind === "beat" ? { type: "beat", amp: amp ?? 0.06, speed: speed ?? 1.2, phase: r4(phaseOf(root, 1)) } : { type: "pulse", amp: amp ?? 0.05, speed: speed ?? 1.4, phase: r4(phaseOf(root, 2 * Math.PI)) };
      }
      anims.set(m.id, a);
      owner.set(m.id, i);
    }
    for (const r of roots) driverOf.set(r.id, { speed: speed ?? (verb === "swing" ? 1.2 : 1.5), axis, verb, ...(amp !== undefined ? { amp } : {}) });
    driverOf.set(e.target, driverOf.get(roots[0]!.id)!);
  }
  return anims.size ? parts.map((p) => (anims.has(p.id) ? { ...p, anim: anims.get(p.id)! } : p)) : parts;
}

/** Do two parts touch (world boxes overlap or nearly meet)? Boxes are the parts' own boxes turned into world axes. */
function touches(a: Scene3DPart, b: Scene3DPart): boolean {
  const box = (p: Scene3DPart) => {
    const h = halfExtents(p), q = quatOf(p), s = typeof p.scale === "number" ? [p.scale, p.scale, p.scale] : Array.isArray(p.scale) ? (p.scale as number[]) : [1, 1, 1];
    // world half extents of a turned box: each own axis i (a column of the rotation) contributes |col_i[k]| * h_i along world axis k
    const ext: V3 = [0, 0, 0];
    for (let i = 0; i < 3; i++) { const e: V3 = [0, 0, 0]; e[i] = 1; const col = rotateVec(q, e); for (let k = 0; k < 3; k++) ext[k] = ext[k]! + Math.abs(col[k]!) * h[i]! * Math.abs(s[i] ?? 1); }
    const c = posOf(p);
    return { lo: c.map((v, k) => v - ext[k]!), hi: c.map((v, k) => v + ext[k]!) };
  };
  const A = box(a), B = box(b), tol = 0.04 + 0.05 * Math.min(sizeOf(a), sizeOf(b));
  return [0, 1, 2].every((k) => A.lo[k]! <= B.hi[k]! + tol && B.lo[k]! <= A.hi[k]! + tol);
}

/**
 * Split same-shape copies into separate rings: first into slabs along the axle (a jet's fan and each compressor stage), then into
 * spatial clusters (twin propellers on two wings). Copies in one ring are linked through their nearest neighbours.
 */
function rings(list: Scene3DPart[], axis?: V3 | null): Scene3DPart[][] {
  if (list.length < 3) return [list];
  let slabs: Scene3DPart[][] = [list];
  const dist = (a: Scene3DPart, b: Scene3DPart) => len(sub(posOf(a), posOf(b)));
  const nnOf = (g: Scene3DPart[]) => { const nn = g.map((a) => Math.min(...g.filter((b) => b !== a).map((b) => dist(a, b)))).sort((x, y) => x - y); return nn[Math.floor(nn.length / 2)] ?? 0; };
  if (axis) {
    const sorted = [...list].sort((a, b) => dot(posOf(a), axis) - dot(posOf(b), axis)), gap = 0.05 + 0.1 * nnOf(list);
    slabs = [[sorted[0]!]];
    for (let i = 1; i < sorted.length; i++) {
      if (dot(posOf(sorted[i]!), axis) - dot(posOf(sorted[i - 1]!), axis) > gap) slabs.push([]);
      slabs[slabs.length - 1]!.push(sorted[i]!);
    }
  }
  const out: Scene3DPart[][] = [];
  for (const g of slabs) {
    if (g.length < 3) { out.push(g); continue; }
    const t = 1.6 * nnOf(g) + 1e-6, root = g.map((_, i) => i);
    const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)));
    for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (dist(g[i]!, g[j]!) <= t) root[find(i)] = find(j);
    const comp = new Map<number, Scene3DPart[]>();
    g.forEach((p, i) => { const k = find(i); (comp.get(k) ?? comp.set(k, []).get(k)!).push(p); });
    out.push(...comp.values());
  }
  return out;
}

/**
 * Repair rotors written by hand (no rig). Copies (same group or id stem, at least 3) that sit evenly on a circle are one rotor when:
 *   1. they all spin about the circle's axis but each about its own middle      -> they turn together about the circle's centre;
 *   2. they spin about their OWN long axis ("self"), which points outward        -> the author meant the fan to turn: about the circle's axis;
 *   3. they hang on a spinning hub (parent) but spin some other way              -> they turn with the hub;
 *   4. they have no motion, touch a spinning hub and circle its axle             -> they turn with the hub (blades left behind).
 * Wheels of a car (a rectangle of 4 whose axles are not radial) and planet gears (axles parallel to the circle's axis) are left alone.
 */
export function fixRotors(parts: Scene3DPart[]): Scene3DPart[] {
  const ctx = context(parts);
  const out = new Map<string, Scene3DAnim>();
  const sets = new Map<string, Scene3DPart[]>();
  for (const p of parts) {
    const a = p.anim;
    if (a && (a.inherited || a.axisSpace === "local" || a.type !== "spin" || a.rollRadius)) continue;
    // same shape AND told to turn the same way (a stage spinning "x" and a fan spinning "self" are separate sets, even if their blades match)
    const key = `${shapeKey(p)}|${a ? JSON.stringify(a.axis ?? "y") : "still"}`;
    (sets.get(key) ?? sets.set(key, []).get(key)!).push(p);
  }
  const report = (list: Scene3DPart[], why: string) => noteRepair({ kind: "fixed", id: stemOf(list[0]!), message: `${list.length} copies of "${stemOf(list[0]!)}" ${why}` });
  // the axle a set of copies would turn about, if it is already known (their hub's, or the one world axis they all spin about)
  const knownAxis = (set: Scene3DPart[]): V3 | null => {
    const parent = set[0]!.parent ? ctx.byId.get(set[0]!.parent!) : undefined, pa = parent?.anim;
    if (parent && pa && pa.type === "spin") return pa.axis === "self" ? selfAxis(parent) : parseAxis(pa.axis ?? "y");
    const sp = set.filter((p) => p.anim);
    if (sp.length && sp.every((p) => p.anim!.axis !== "self" && JSON.stringify(p.anim!.axis ?? "y") === JSON.stringify(sp[0]!.anim!.axis ?? "y"))) return parseAxis(sp[0]!.anim!.axis ?? "y");
    if (sp.length >= 2 && sp.every((p) => p.anim!.axis === "self")) { const n = cross(selfAxis(sp[0]!), selfAxis(sp.find((q) => Math.abs(dot(selfAxis(q), selfAxis(sp[0]!))) < 0.95) ?? sp[1]!)); return len(n) > 1e-6 ? norm(n) : null; }
    return null;
  };
  for (const all of [...sets.values()].flatMap((set) => rings(set, knownAxis(set)))) {
    if (all.length < 3) continue;
    const spinning = all.filter((p) => p.anim), still = all.filter((p) => !p.anim);
    const P = (l: Scene3DPart[]) => l.map(posOf);
    const parent = all[0]!.parent ? ctx.byId.get(all[0]!.parent!) : undefined;
    const pa = parent?.anim && parent.anim.type === "spin" && !parent.anim.rollRadius ? parent.anim : undefined;
    // 3 and 4 (hub first): copies hanging on a spinning hub, on a circle about the hub's axle, turn with it
    if (parent && pa) {
      const hubAxis = pa.axis === "self" ? selfAxis(parent) : parseAxis(pa.axis ?? "y");
      const hubPivot = vec3(pa.pivot) ?? posOf(parent);
      const ring = hubAxis ? circleOf(P(all), hubAxis) : null;
      if (hubAxis && ring && len(sub(sub(ring.c, hubPivot), mul(hubAxis, dot(sub(ring.c, hubPivot), hubAxis)))) < 0.2 * ring.r + 0.03) {
        const own = spinning.filter((p) => { const ax = p.anim!.axis === "self" ? selfAxis(p) : parseAxis(p.anim!.axis ?? "y"); return !ax || Math.abs(dot(ax, hubAxis)) < 0.98 || !p.anim!.pivot; });
        if (own.length) {
          for (const p of all) out.set(p.id, { ...pa, axis: rv(hubAxis), pivot: rv(hubPivot), inherited: true } as Scene3DAnim);
          report(all, `hang on the spinning "${parent.id}" but had their own spin: they now turn with it about its axle`);
          continue;
        }
      }
    }
    if (spinning.length < 3) continue;
    // 1: all spin about one world axis, each about its own middle
    const first = spinning[0]!.anim!;
    const sameAxis = spinning.every((p) => JSON.stringify(p.anim!.axis ?? "y") === JSON.stringify(first.axis ?? "y"));
    if (sameAxis && first.axis !== "self" && spinning.every((p) => !p.anim!.pivot)) {
      const ax = parseAxis(first.axis ?? "y");
      const ring = ax ? circleOf(P(spinning), ax) : null;
      if (ax && ring) {
        for (const p of spinning) out.set(p.id, { ...p.anim!, pivot: rv(ring.c) });
        report(spinning, `sit on a circle and spin about its axis: they now turn together about its centre [${rv(ring.c).join(", ")}] instead of each about its own middle`);
        continue;
      }
    }
    // 2: "self" spins on copies whose own axes point outward from the circle (blades turning on their own length: the folding fan)
    if (spinning.every((p) => p.anim!.axis === "self" && !p.anim!.pivot)) {
      const ring = circleOf(P(spinning));
      if (ring && spinning.every((p) => { const rad = norm(sub(sub(posOf(p), ring.c), mul(ring.n, dot(sub(posOf(p), ring.c), ring.n)))); return Math.abs(dot(selfAxis(p), rad)) > 0.8; })) {
        for (const p of spinning) out.set(p.id, { ...p.anim!, axis: rv(ring.n), pivot: rv(ring.c) });
        report(spinning, `spun each about its own length (axis "self"), which folds the blades: they now turn together about the rotor's axis [${rv(ring.n).join(", ")}] through [${rv(ring.c).join(", ")}]`);
        continue;
      }
    }
    void still;
  }
  // 4: loose copies with no motion that touch a spinning part and circle its axle (the blades were left behind beside a spinning hub)
  const spinners = parts.filter((p) => p.anim?.type === "spin" && !p.anim.inherited && !p.anim.rollRadius && p.anim.axisSpace !== "local");
  if (spinners.length) {
    const loose = new Map<string, Scene3DPart[]>();
    for (const p of parts) if (!p.anim && !out.has(p.id) && !p.parent && p.role !== "ground") { const k = shapeKey(p); (loose.get(k) ?? loose.set(k, []).get(k)!).push(p); }
    for (const set of loose.values()) {
      if (set.length < 3) continue;
      for (const s of spinners) {
        const ax = s.anim!.axis === "self" ? selfAxis(s) : parseAxis(s.anim!.axis ?? "y");
        const piv = vec3(s.anim!.pivot) ?? posOf(s);
        const list = ax ? rings(set, ax).find((r) => r.length >= 3 && r.every((p) => touches(p, s))) : undefined;
        if (!list) continue;
        const ring = ax ? circleOf(list.map(posOf), ax) : null;
        if (!ax || !ring || len(sub(sub(ring.c, piv), mul(ax, dot(sub(ring.c, piv), ax)))) > 0.2 * ring.r + 0.03) continue;
        if (!list.every((p) => touches(p, s))) continue;
        for (const p of list) out.set(p.id, { ...s.anim!, axis: rv(ax), pivot: rv(piv), inherited: true } as Scene3DAnim);
        report(list, `touch the spinning "${s.id}" and circle its axle but did not move: they now turn with it`);
        break;
      }
    }
  }
  return out.size ? parts.map((p) => (out.has(p.id) ? { ...p, anim: out.get(p.id)! } : p)) : parts;
}
