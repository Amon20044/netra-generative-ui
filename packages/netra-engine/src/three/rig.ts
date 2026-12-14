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
 * "at" is a point: an anchor "@id.anchor" or [x,y,z]. "axis" is "x" | "-y" | [x,y,z] | "self" (the part's own main axis).
 * Defaults are fixed rules, never measured guesses:
 *   at omitted    -> every named root moves about its own centre (orbit: the scene origin). Several roots that should move as ONE body
 *                    are rigged through what carries them (the hub they are parented to), or given one shared "at".
 *   axis omitted  -> each root's own main axis ("self"); a swing whose "at" names an edge ("@lid.back-top") turns about that edge line;
 *                    an orbit turns about +y.
 *   follow ratio  -> "ratio" when given; between two gears, -teeth(driver) / teeth(follower); otherwise the entry is reported, not guessed.
 * "stagger" (a fraction of one cycle) offsets the named roots in the order they are written, so they move in sequence.
 *
 * `applyRig` turns this into the engine's own per-part motion (spin / swing / slide / orbit / pulse / beat with world axes and pivots).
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

/** Joint verbs and their synonyms (verbs only: an object's name never selects a joint). */
const ALIASES: Record<string, RigVerb> = {
  turn: "turn", spin: "turn", rotate: "turn", revolve: "turn",
  swing: "swing", hinge: "swing", rock: "swing", tilt: "swing", oscillate: "swing", nod: "swing",
  slide: "slide", slider: "slide", reciprocate: "slide", translate: "slide",
  orbit: "orbit",
  pulse: "pulse", beat: "pulse", breathe: "pulse", throb: "pulse",
  follow: "follow", mesh: "follow", driven: "follow",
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
  const under = (p: Scene3DPart) => { let cur = p.parent; for (let hops = 0; cur && hops <= ctx.parts.length; hops++) { if (named.has(cur)) return true; cur = ctx.byId.get(cur)?.parent; } return false; };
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

/** The world centre of a part's own box (a loft's or mesh's box is not centred on its origin). */
function centreOfPart(p: Scene3DPart): V3 {
  const { c } = boxOf(p), q = quatOf(p), s = typeof p.scale === "number" ? [p.scale, p.scale, p.scale] : Array.isArray(p.scale) ? (p.scale as number[]) : [1, 1, 1];
  return add(posOf(p), rotateVec(q, [c[0] * (s[0] ?? 1), c[1] * (s[1] ?? 1), c[2] * (s[2] ?? 1)]));
}

/** Turn the authored rig into per-part engine motion. Parts are in world space (after the hierarchy pass). */
export function applyRig(parts: Scene3DPart[], rig: RigEntry[]): Scene3DPart[] {
  if (!rig.length) return parts;
  const ctx = context(parts);
  const anims = new Map<string, Scene3DAnim>();
  const owner = new Map<string, number>(); // which rig entry set a part's motion (a later entry on a sub-assembly wins over its whole assembly)
  const driverOf = new Map<string, { speed: number; verb: RigVerb; amp?: number }>();
  const ordered = rig.map((e, i) => ({ e, i })).sort((a, b) => Number(a.e.verb === "follow") - Number(b.e.verb === "follow"));
  for (const { e, i } of ordered) {
    const { roots, members } = select(ctx, e.target);
    if (!roots.length) { noteRepair({ kind: "lost", message: `rig ${e.verb} "${e.target}": no part, group or entity has that name, so nothing moves there` }); continue; }
    const shared = pointOf(ctx, e.at);
    if (e.at !== undefined && !shared) { noteRepair({ kind: "lost", id: roots[0]!.id, message: `rig ${e.verb} "${e.target}": "${String(e.at)}" is not a point or an anchor of a placed part, so nothing moves there` }); continue; }
    const declared = e.axis !== undefined && e.axis !== "self" ? parseAxis(e.axis) : null;
    if (e.axis !== undefined && e.axis !== "self" && !declared) { noteRepair({ kind: "lost", id: roots[0]!.id, message: `rig ${e.verb} "${e.target}": axis ${JSON.stringify(e.axis)} is not x, y, z, -x, -y, -z or a vector, so nothing moves there` }); continue; }
    const edge = e.verb === "swing" ? edgeAxis(ctx, e.at) : null;
    let verb = e.verb, speed = e.speed, amp = e.amp;
    if (verb === "follow") {
      const driver = e.of ? select(ctx, e.of).roots[0] : undefined;
      const src = e.of ? driverOf.get(e.of) ?? (driver && driverOf.get(driver.id)) : undefined;
      if (!src || !driver) { noteRepair({ kind: "lost", id: roots[0]!.id, message: `rig follow "${e.target}": "${e.of ?? ""}" is not rigged yet (rig the driver with turn or swing first)` }); continue; }
      const follower = roots[0]!;
      const teeth = (p: Scene3DPart) => (p.type === "gear" ? Number(p.size?.[2]) || 0 : 0);
      const ratio = e.ratio ?? (teeth(driver) && teeth(follower) ? -teeth(driver) / teeth(follower) : undefined);
      if (ratio === undefined) { noteRepair({ kind: "lost", id: follower.id, message: `rig follow "${e.target}": give "ratio" (only two gears have a ratio from their teeth)` }); continue; }
      verb = src.verb === "swing" ? "swing" : "turn";
      speed = src.verb === "swing" ? src.speed : src.speed * ratio;
      if (src.verb === "swing") amp = (src.amp ?? 30) * Math.abs(ratio);
    }
    const axisOf = (root: Scene3DPart): V3 => declared ?? edge ?? (verb === "orbit" ? [0, 1, 0] : selfAxis(root));
    const pivotOf = (root: Scene3DPart): V3 => shared ?? (verb === "orbit" ? [0, 0, 0] : centreOfPart(root));
    const phaseOf = (root: Scene3DPart | undefined, cycle: number) => (e.stagger && root ? roots.indexOf(root) * e.stagger * cycle : 0);
    const rootOf = (m: Scene3DPart): Scene3DPart | undefined => {
      let cur: Scene3DPart | undefined = m;
      for (let hops = 0; cur && hops <= parts.length; hops++) { if (roots.includes(cur)) return cur; cur = cur.parent ? ctx.byId.get(cur.parent) : undefined; }
      return undefined;
    };
    for (const m of members) {
      if ((owner.get(m.id) ?? -1) > i && !roots.includes(m)) continue;
      const inherited = !roots.includes(m) ? { inherited: true } : {};
      const root = rootOf(m) ?? roots[0]!;
      const axis = axisOf(root), ax = rv(axis), pivot = pivotOf(root);
      let a: Scene3DAnim;
      if (verb === "turn") a = { type: "spin", axis: ax, axisVec: ax, pivot: rv(pivot), speed: speed ?? 1.5, phase: 0, ...inherited };
      else if (verb === "swing") {
        const [lo, hi] = e.range ?? [-(amp ?? 30), amp ?? 30];
        a = { type: "swing", axis: ax, axisVec: ax, pivot: rv(pivot), amp: r4(Math.abs(hi - lo) / 2), bias: r4((hi + lo) / 2), speed: speed ?? 1.2, phase: r4(phaseOf(root, 2 * Math.PI)), ...inherited } as Scene3DAnim;
      } else if (verb === "slide") {
        const [lo, hi] = e.range ?? [0, Math.max(0.2, 0.5 * sizeOf(root))];
        a = { type: "slide", axis: ax, axisVec: ax, amp: r4(Math.abs(hi - lo) / 2), bias: r4((hi + lo) / 2), speed: speed ?? 2, phase: r4(phaseOf(root, 2 * Math.PI)), ...inherited } as Scene3DAnim;
      } else if (verb === "orbit") {
        const d = sub(posOf(m), pivot), along = dot(d, axis), r = sub(d, mul(axis, along)), { u, w } = orbitFrame(axis);
        a = { type: "orbit", axisVec: ax, center: rv(add(pivot, mul(axis, along))), radius: r4(len(r)), phase: r4(Math.atan2(dot(r, w), dot(r, u))), speed: speed ?? 0.5, ...inherited } as Scene3DAnim;
      } else {
        // pulse: each named part swells about its own centre (only the named parts, not what hangs on them)
        if (!roots.includes(m)) continue;
        a = e.kind === "beat" ? { type: "beat", amp: amp ?? 0.06, speed: speed ?? 1.2, phase: r4(phaseOf(root, 1)) } : { type: "pulse", amp: amp ?? 0.05, speed: speed ?? 1.4, phase: r4(phaseOf(root, 2 * Math.PI)) };
      }
      anims.set(m.id, a);
      owner.set(m.id, i);
    }
    const drive = { speed: speed ?? (verb === "swing" ? 1.2 : 1.5), verb, ...(amp !== undefined ? { amp } : {}) };
    for (const r of roots) driverOf.set(r.id, drive);
    driverOf.set(e.target, drive);
  }
  return anims.size ? parts.map((p) => (anims.has(p.id) ? { ...p, anim: anims.get(p.id)! } : p)) : parts;
}
