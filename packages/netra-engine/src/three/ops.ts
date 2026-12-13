/**
 * The operator stack: Blender-style modifiers as plain, deterministic data.
 *
 * A model (or a recipe) describes ONE blade, ONE wheel, ONE engine, then says how
 * to repeat it: `radial` around an axis, `array` along an offset, `ring` on a
 * circle, `mirror` across a plane, `grid`, plus `set` to restyle. The maths
 * (quaternions about an axis through a centre, pivots that follow the copies) is
 * done here, in code, so a propeller costs ~30 tokens and its blades are exactly
 * 120 degrees apart. Ops reference earlier parts by id or group and run in order,
 * which also makes them stream-friendly: each op is a complete, self-contained step.
 */
import { noteRepair } from "./repairs.js";
import type { Scene3DPart } from "./spec.js";
import { partShape, partToSdf } from "./sdfParts.js";
import { halfExtents, worldFrames } from "./anchors.js";
import { descendants } from "./hierarchy.js";

type Vec3 = [number, number, number];
type Quat = [number, number, number, number];
const DEG = Math.PI / 180;
export const MAX_PARTS = 320;
const AXES = { x: 0, y: 1, z: 2 } as const;
type Axis = keyof typeof AXES;

const num = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const vec = (v: unknown, d: Vec3 = [0, 0, 0]): Vec3 =>
  Array.isArray(v) && v.length >= 3 ? [num(v[0], -500, 500, d[0]), num(v[1], -500, 500, d[1]), num(v[2], -500, 500, d[2])] : d;
const axisOf = (v: unknown, d: Axis = "y"): Axis => (v === "x" || v === "y" || v === "z" ? v : d);

// ---------------------------------------------------------------- quaternion maths (three.js XYZ euler convention)
export function eulerToQuat(rotDeg: Vec3): Quat {
  const [x, y, z] = [rotDeg[0] * DEG * 0.5, rotDeg[1] * DEG * 0.5, rotDeg[2] * DEG * 0.5];
  const c1 = Math.cos(x), c2 = Math.cos(y), c3 = Math.cos(z), s1 = Math.sin(x), s2 = Math.sin(y), s3 = Math.sin(z);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}
export function qMul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}
export function axisAngleQuat(axis: Axis, deg: number): Quat {
  const h = deg * DEG * 0.5, s = Math.sin(h);
  return [axis === "x" ? s : 0, axis === "y" ? s : 0, axis === "z" ? s : 0, Math.cos(h)];
}
export function rotateVec(q: Quat, v: Vec3): Vec3 {
  const [qx, qy, qz, qw] = q, [x, y, z] = v;
  const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
  return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx];
}
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const round = (v: number) => Math.round(v * 1e5) / 1e5;
const roundVec = (v: Vec3): Vec3 => [round(v[0]), round(v[1]), round(v[2])];

/**
 * The rotation of a mirrored copy. Reflecting across the plane normal to axis i turns R into M R M (M = that reflection): for a quaternion,
 * the two components off axis i change sign. Paired with the local scale negated along i, the copy is the exact mirror image: M R S =
 * (M R M)(M S). Keeping R unchanged (the old way) is only right when R commutes with M, so a swept wing or tilted part came out wrong.
 */
export function reflectQuat(q: Quat, i: number): Quat {
  return [i === 0 ? q[0] : -q[0], i === 1 ? q[1] : -q[1], i === 2 ? q[2] : -q[2], q[3]];
}
function partQuat(p: Scene3DPart): Quat {
  return p.quat && p.quat.length === 4 ? (p.quat as Quat) : eulerToQuat((p.rot ?? [0, 0, 0]) as Vec3);
}

/**
 * A rigid assembly spins as ONE: parts copied around a centre (fan blades, propeller blades, spokes) whose spin is about the pattern's
 * axis turn about that centre, not each about its own middle (which smears them into a "flower"). A spin about the part's own axis
 * ("self": planet gears, rollers) or one with an explicit pivot is left as written.
 */
function sharePatternSpin(list: Scene3DPart[], axis: Axis, center: Vec3): void {
  for (const p of list) {
    const a = p.anim;
    if (!a || a.axisSpace === "local" || (a.type !== "spin" && a.type !== "swing") || a.pivot) continue;
    const ax = a.axis;
    const same = ax === undefined || ax === axis || ax === "-" + axis || ax === "+" + axis || (Array.isArray(ax) && Math.abs((ax as number[])[AXES[axis]] ?? 0) > 0.98 * Math.hypot(...(ax as number[])));
    if (!same || (ax as unknown) === "self") continue;
    p.anim = { ...a, axis: ax ?? axis, pivot: roundVec(center) };
    noteRepair({ kind: "fixed", id: (p.group ?? p.id), message: `"${p.group ?? p.id}" copies spin together about the pattern centre (one rigid assembly), not each about its own middle` });
  }
}

const BLADE_LIKE = /blade|vane|fin\b|fins|spoke|petal|paddle|rotor|propell|impeller|sail|tooth|teeth|slat|louver|bristle/i;

/**
 * A blade, vane or spoke repeated around a hub points OUT from it. When a model writes the blade with its long side lying along the
 * circle (dimensions swapped: the copies overlap into a ring), turn it 90 degrees about the pattern axis, in place, so it radiates.
 * A part whose long side runs along the pattern axis (a rocket fin standing up) or already points outward is left alone.
 */
function radialize(t: Scene3DPart, axis: Axis, center: Vec3): void {
  if (t.type !== "box" || !Array.isArray(t.size) || t.size.length < 3) return;
  if (t.role ? t.role !== "blade" : !BLADE_LIKE.test(`${t.id} ${t.group ?? ""} ${t.label ?? ""}`)) return;
  const s = t.size as number[];
  const k = (s[0] ?? 0) >= (s[1] ?? 0) && (s[0] ?? 0) >= (s[2] ?? 0) ? 0 : (s[1] ?? 0) >= (s[2] ?? 0) ? 1 : 2;
  const local: Vec3 = [0, 0, 0]; local[k] = 1;
  const L = rotateVec(partQuat(t), local);
  const ai = AXES[axis];
  const r: Vec3 = sub((t.pos ?? [0, 0, 0]) as Vec3, center); r[ai] = 0;
  const rl = Math.hypot(r[0], r[1], r[2]);
  if (rl < 1e-6) return;
  const dotLR = Math.abs((L[0] * r[0] + L[1] * r[1] + L[2] * r[2]) / rl), dotLA = Math.abs(L[ai] ?? 0);
  if (dotLR > 0.35 || dotLA > 0.6) return;
  const nq = qMul(axisAngleQuat(axis, 90), partQuat(t));
  t.quat = [round(nq[0]), round(nq[1]), round(nq[2]), round(nq[3])];
  delete t.rot;
  noteRepair({ kind: "fixed", id: t.id, message: `"${t.id}": its long side lay along the circle, so the copies would overlap into a ring; it was turned to point out from the hub` });
}

/** Rotate a whole part (position, orientation and animation pivot) about an axis through `center`. */
function rotatedCopy(p: Scene3DPart, axis: Axis, deg: number, center: Vec3): Scene3DPart {
  const q = axisAngleQuat(axis, deg);
  const copy: Scene3DPart = { ...p };
  copy.pos = roundVec(add(rotateVec(q, sub((p.pos ?? [0, 0, 0]) as Vec3, center)), center));
  const nq = qMul(q, partQuat(p));
  copy.quat = [round(nq[0]), round(nq[1]), round(nq[2]), round(nq[3])];
  delete copy.rot;
  if (p.anim?.pivot) copy.anim = { ...p.anim, pivot: roundVec(add(rotateVec(q, sub(p.anim.pivot as Vec3, center)), center)) };
  return copy;
}

function translatedCopy(p: Scene3DPart, offset: Vec3): Scene3DPart {
  const copy: Scene3DPart = { ...p, pos: roundVec(add((p.pos ?? [0, 0, 0]) as Vec3, offset)) };
  if (p.anim?.pivot) copy.anim = { ...p.anim, pivot: roundVec(add(p.anim.pivot as Vec3, offset)) };
  return copy;
}

// ---------------------------------------------------------------- the stack
export interface OpContext {
  /** Input poses are already in scene coordinates. */
  resolved?: boolean;
  /**
   * The ops were written in WORLD space ("space":"world" scenes and recipes): a pattern's centre and axis are where they are in the
   * world, even for a part that has a parent (whose placement is already in the parent's frame here). Copies of such a part are made
   * in the world and converted back to the parent's frame, so blades parented to a hub still go round the hub's real axis.
   */
  world?: boolean;
  /** Validate and clamp a raw part object (supplied by spec.ts). */
  makePart: (raw: unknown, index: number) => Scene3DPart | null;
}

function select(parts: Scene3DPart[], of: unknown): Scene3DPart[] {
  const key = String(of ?? "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
  if (!key) return [];
  // An id selects that part AND every copy made from it (copies share its group), like a Blender object with its modifiers.
  return parts.filter((p) => p.id === key || (p.group ?? p.id) === key);
}

/** Apply an ordered list of ops to a parts list. Never throws; unknown ops are skipped; total parts are capped. */
export function applyOps(initial: Scene3DPart[], ops: unknown[], ctx: OpContext): Scene3DPart[] {
  let parts = [...initial];
  const taken = new Set(parts.map((p) => p.id));
  const uniqueId = (base: string, k: number): string => {
    let id = `${base}-${k}`, n = k;
    while (taken.has(id)) id = `${base}-${++n}`;
    taken.add(id);
    return id;
  };
  // Copies remember what they were copied from, so copying a parent copies its whole subtree (children keep their LOCAL placement).
  const source = new WeakMap<Scene3DPart, Scene3DPart>();
  const flip = new WeakMap<Scene3DPart, number>();
  const push = (items: Scene3DPart[]) => {
    for (const p of items) {
      if (parts.length >= MAX_PARTS) { noteRepair({kind:"lost",message:"Copies exceed the scene part limit."}); break; }
      parts.push(p);
      const src = source.get(p);
      if (!src) continue;
      const kids = descendants(parts, [src.id]);
      if (!kids.length) continue;
      const map = new Map<string, string>([[src.id, p.id]]);
      for (const d of kids) {
        if (parts.length >= MAX_PARTS) { noteRepair({kind:"lost",message:"Copies exceed the scene part limit."}); break; }
        const id = uniqueId(d.id, 1);
        map.set(d.id, id);
        const copy: Scene3DPart = { ...d, id, parent: map.get(d.parent ?? "") ?? p.id };
        delete copy.label;
        const f = flip.get(p);
        if (f !== undefined) { // a mirrored subtree: reflect each child's local placement
          const pos = [...((d.pos ?? [0, 0, 0]) as Vec3)] as Vec3; pos[f] = -(pos[f] ?? 0);
          const sc = d.scale === undefined ? [1, 1, 1] : Array.isArray(d.scale) ? [...d.scale] : [d.scale, d.scale, d.scale];
          sc[f] = -(sc[f] ?? 1);
          copy.pos = pos; copy.scale = sc as Vec3;
          if (d.anim?.pivot) {
            const pivot = [...d.anim.pivot] as Vec3;
            pivot[f] = -pivot[f]!;
            copy.anim = { ...d.anim, pivot: roundVec(pivot) };
          }
          if (d.quat || d.rot) { const rq = reflectQuat(partQuat(d), f); copy.quat = [round(rq[0]), round(rq[1]), round(rq[2]), round(rq[3])]; delete copy.rot; }
        }
        parts.push(copy);
      }
    }
  };

  for (const raw of ops.slice(0, 40)) {
    if (!raw || typeof raw !== "object") continue;
    const op = raw as Record<string, unknown>;
    const kind = String(op.op ?? "");
    const KNOWN = /^(add|radial|ring|array|grid|mirror|set|delete|union|subtract|intersect|smooth-union|smooth-subtract|smooth-intersect|blend|blob)$/;
    if (!KNOWN.test(kind)) { noteRepair({ kind: "lost", message: `op "${kind.slice(0, 24)}" is not an op and was skipped (ops: radial, ring, array, grid, mirror, set, delete, add, union, subtract, intersect, smooth-union...)` }); continue; }
    if (parts.length >= MAX_PARTS && kind !== "set" && kind !== "delete") { noteRepair({ kind: "lost", message: `op ${kind} on "${String(op.of ?? "").slice(0, 32)}" was skipped: the scene already has ${MAX_PARTS} parts` }); continue; }
    try {
      if (kind === "add") {
        const p = ctx.makePart(op, parts.length);
        if (p && !taken.has(p.id)) { taken.add(p.id); push([p]); }
        continue;
      }
      let targets = select(parts, op.of);
      if (!targets.length) {
        const ids = parts.map((p) => p.id).filter((id, i, a) => a.indexOf(id) === i).slice(0, 24).join(", ");
        noteRepair({ kind: "lost", message: `op ${kind} names "${String(op.of ?? "").slice(0, 32)}", which is not a part, so it did nothing (ids: ${ids})` });
        continue;
      }
      // Copy ops act on subtree ROOTS (a child travels with its parent and keeps its local placement).
      if (/^(radial|ring|array|grid|mirror)$/.test(kind)) { const ids = new Set(targets.map((t) => t.id)); targets = targets.filter((t) => !t.parent || !ids.has(t.parent)); }
      // Boolean modelling across parts: { op: "subtract", of: "hull", with: ["window", "door"], k?: 0.1 }. The operands are consumed (unless keep: true)
      // and the base part becomes ONE smooth solid: union / subtract / intersect, or their smooth (blob) versions.
      if (/^(union|subtract|intersect|smooth-union|smooth-subtract|smooth-intersect|blend|blob)$/.test(kind)) {
        const base = targets[0] as Scene3DPart;
        const withIds = (Array.isArray(op.with) ? op.with : op.with !== undefined ? [op.with] : []).slice(0, 12);
        const operands: Scene3DPart[] = [];
        for (const w of withIds) for (const c of select(parts, w)) if (c !== base && !operands.includes(c)) operands.push(c);
        const baseNode = partShape(base);
        const frames = worldFrames(parts, new Set(), ctx.resolved);
        const baseFrame = frames.get(base.id);
        if (!baseNode || !baseFrame || !operands.length) { noteRepair({ kind: "lost", id: base.id, message: `op ${kind} on "${base.id}" ${!operands.length ? `"with" names no existing part` : "needs a valid solid"}` }); continue; }
        const [x, y, z, w] = baseFrame.quat, inverse: Quat = [-x, -y, -z, w];
        const nodes = operands.map((c) => {
          const frame = frames.get(c.id);
          if (!frame) return null;
          const offset = frame.pos.map((v, i) => v - baseFrame.pos[i]!) as Vec3;
          const node = partToSdf({ ...c, pos: rotateVec(inverse, offset), quat: qMul(inverse, frame.quat) });
          if (!node) return null;
          return baseFrame.scale.some((v) => v !== 1)
            ? { mod: "scale", by: baseFrame.scale.map((v) => 1 / v), of: node }
            : node;
        });
        if (nodes.some((node) => !node)) {
          noteRepair({ kind: "lost", id: base.id, message: `op ${kind} on "${base.id}" has an unsupported or unplaced operand` });
          continue;
        }
        if (op.keep !== true && (operands.some((o) => descendants(parts, [o.id]).length || o.id === base.parent))) {
          noteRepair({ kind: "lost", id: base.id, message: `op ${kind} would consume a parent node; set keep:true or use leaf cutters` });
          continue;
        }
        const k = num(op.k, 0, 20, 0);
        const identity = { ...base };
        delete identity.size; delete identity.base; delete identity.edit; delete identity.modifiers;
        const solid = ctx.makePart({ ...identity, type: "sdf", sdf: { op: kind, ...(k > 0 ? { k } : {}), of: [baseNode, ...nodes] }, res: op.res, smooth: op.smooth, extent: op.extent }, 0);
        if (!solid) continue;
        if (op.keep !== true) parts = parts.filter((q) => !operands.includes(q));
        parts = parts.map((q) => (q === base ? solid : q));
        continue;
      }
      const retag = (copy: Scene3DPart, t: Scene3DPart, k: number): Scene3DPart => {
        const out: Scene3DPart = { ...copy, id: uniqueId(t.id, k + 1), group: op.group ? String(op.group) : (t.group ?? t.id) };
        delete out.label; // only the original carries the label
        source.set(out, t);
        return out;
      };
      if (kind === "radial") {
        const count = Math.round(num(op.count, 2, 32, 3)), axis = axisOf(op.axis), center = vec(op.center);
        const start = num(op.start, -360, 360, 0), sweep = num(op.sweep, -360, 360, 360);
        const step = Math.abs(sweep) >= 360 ? sweep / count : sweep / Math.max(1, count - 1);
        // world-authored parts with a parent: pattern them in the world, then express each copy in the parent's frame again
        const frames = ctx.world && targets.some((t) => t.parent) ? worldFrames(parts, new Set(), ctx.resolved) : null;
        const inParent = (t: Scene3DPart) => {
          const pf = frames && t.parent ? frames.get(t.parent) : undefined;
          return pf && pf.scale.every((v) => Math.abs(v - 1) < 1e-6) ? pf : undefined;
        };
        const toWorld = (t: Scene3DPart): Scene3DPart => {
          const pf = inParent(t);
          if (!pf) return t;
          const w: Scene3DPart = { ...t, pos: roundVec(add(pf.pos as Vec3, rotateVec(pf.quat as Quat, (t.pos ?? [0, 0, 0]) as Vec3))) };
          const q = qMul(pf.quat as Quat, partQuat(t)); w.quat = [round(q[0]), round(q[1]), round(q[2]), round(q[3])]; delete w.rot;
          if (t.anim?.pivot) w.anim = { ...t.anim, pivot: roundVec(add(pf.pos as Vec3, rotateVec(pf.quat as Quat, t.anim.pivot as Vec3))) };
          return w;
        };
        const toParent = (w: Scene3DPart, t: Scene3DPart): Scene3DPart => {
          const pf = inParent(t);
          if (!pf) return w;
          const [x, y, z, qw] = pf.quat as Quat, inv: Quat = [-x, -y, -z, qw];
          const l: Scene3DPart = { ...w, pos: roundVec(rotateVec(inv, sub((w.pos ?? [0, 0, 0]) as Vec3, pf.pos as Vec3))) };
          const q = qMul(inv, partQuat(w)); l.quat = [round(q[0]), round(q[1]), round(q[2]), round(q[3])]; delete l.rot;
          if (w.anim?.pivot) l.anim = { ...w.anim, pivot: roundVec(rotateVec(inv, sub(w.anim.pivot as Vec3, pf.pos as Vec3))) };
          return l;
        };
        const worldOf = new Map(targets.map((t) => [t, toWorld(t)] as const));
        targets.forEach((t) => {
          const w = worldOf.get(t)!;
          radialize(w, axis, center);
          if (w !== t && (w.quat !== undefined)) { const back = toParent(w, t); t.quat = back.quat; delete t.rot; }
        });
        const made: Scene3DPart[] = [];
        for (let k = 0; k < count; k++) {
          for (const t of targets) {
            if (k === 0 && start === 0) continue;
            made.push(retag(toParent(rotatedCopy(worldOf.get(t)!, axis, start + step * k, center), t), t, k));
          }
        }
        if (start !== 0) parts = parts.filter((p) => !targets.includes(p));
        // the shared spin pivot is a world point: only for parts placed in the world (a parented copy rides its parent's spin)
        sharePatternSpin([...targets, ...made].filter((q) => !inParent(q)), axis, center);
        push(made);
        if (op.group) targets.forEach((t) => { t.group = String(op.group); });
      } else if (kind === "ring") {
        // Place `count` copies on a circle of `radius` about the axis through `center` (octaweb engine clusters, bolt circles, seats).
        const count = Math.round(num(op.count, 1, 32, 6)), axis = axisOf(op.axis), center = vec(op.center), radius = num(op.radius, 0, 200, 1);
        const faceOut = op.faceOut !== false;
        const base: Vec3 = axis === "y" ? [radius, 0, 0] : axis === "x" ? [0, radius, 0] : [radius, 0, 0];
        const made: Scene3DPart[] = [];
        for (let k = 0; k < count; k++) {
          const ang = (360 / count) * k + num(op.start, -360, 360, 0);
          const q = axisAngleQuat(axis, ang);
          const t0 = targets[0] as Scene3DPart;
          for (const t of targets) {
            const along = (t.pos ?? [0, 0, 0])[AXES[axis]] ?? 0;
            const off = rotateVec(q, base);
            const pos: Vec3 = add(center, off);
            pos[AXES[axis]] = along + center[AXES[axis]];
            const c: Scene3DPart = { ...t, pos: roundVec(pos) };
            if (faceOut) { const nq = qMul(q, partQuat(t)); c.quat = [round(nq[0]), round(nq[1]), round(nq[2]), round(nq[3])]; delete c.rot; }
            if (t.anim?.pivot) c.anim = { ...t.anim, pivot: roundVec(pos) };
            const placedPart: Scene3DPart = { ...c, id: uniqueId(t0.id, k + 1), group: op.group ? String(op.group) : (t.group ?? t.id) };
            if (k !== 0) delete placedPart.label;
            source.set(placedPart, t);
            made.push(placedPart);
          }
        }
        parts = parts.filter((p) => !targets.includes(p));
        sharePatternSpin(made, axis, center);
        push(made);
      } else if (kind === "array") {
        // The selected parts are ONE rigid unit (a base pair with its two beads, a stair step with its rail post): each copy moves AND
        // turns as a whole about the unit's centre (or "pivot"), so a twisting array of a unit is a true helix. Children ride their copied
        // parent. A single part turns about its own centre, as before.
        const count = Math.round(num(op.count, 2, 64, 3)), offset = vec(op.offset, [1, 0, 0]), rotStep = vec(op.rot);
        const roots = targets.filter((t) => !t.parent || !targets.some((o) => o.id === t.parent));
        const pivot: Vec3 = Array.isArray(op.pivot) ? vec(op.pivot) : roots.length ? (([0, 1, 2] as const).map((i) => roots.reduce((s, t) => s + ((t.pos ?? [0, 0, 0])[i] ?? 0), 0) / roots.length) as unknown as Vec3) : [0, 0, 0];
        const made: Scene3DPart[] = [];
        for (let k = 1; k < count; k++) {
          const turns = rotStep.some((v) => v !== 0), qk = eulerToQuat([rotStep[0] * k, rotStep[1] * k, rotStep[2] * k]);
          for (const t of targets) {
            const p0 = (t.pos ?? [0, 0, 0]) as Vec3;
            const rel = turns ? rotateVec(qk, [p0[0] - pivot[0], p0[1] - pivot[1], p0[2] - pivot[2]]) : [p0[0] - pivot[0], p0[1] - pivot[1], p0[2] - pivot[2]];
            let c = translatedCopy(t, [rel[0]! + pivot[0] - p0[0] + offset[0] * k, rel[1]! + pivot[1] - p0[1] + offset[1] * k, rel[2]! + pivot[2] - p0[2] + offset[2] * k]);
            if (turns) {
              const nq = qMul(qk, partQuat(t));
              c = { ...c, quat: [round(nq[0]), round(nq[1]), round(nq[2]), round(nq[3])] };
              delete c.rot;
            }
            made.push(retag(c, t, k));
          }
        }
        // a row repeated ALONG a support (sleepers on the track, lane marks on the deck, windows along a wall) stops where the support
        // ends: copies whose centre runs past it are dropped (only for loose units in the scene's frame, with a support they sit on)
        const supportOf = (u: Scene3DPart) => {
          if (u.parent) return undefined;
          const up = (u.pos ?? [0, 0, 0]) as Vec3, uh = halfExtents(u);
          return parts.filter((o) => o !== u && !o.parent && !targets.includes(o) && !made.includes(o)).map((o) => ({ o, c: (o.pos ?? [0, 0, 0]) as Vec3, h: halfExtents(o) }))
            .filter(({ c, h }) => [0, 1, 2].every((k) => Math.abs(up[k]! - c[k]!) <= h[k]! + uh[k]! + 0.02))
            .sort((a, b) => b.h[0]! * b.h[1]! * b.h[2]! - a.h[0]! * a.h[1]! * a.h[2]!)[0];
        };
        const dir = Math.hypot(offset[0], offset[1], offset[2]) > 1e-9 ? offset.map((v) => v / Math.hypot(offset[0], offset[1], offset[2])) as Vec3 : null;
        let trimmed = 0;
        const kept = dir ? made.filter((c) => {
          const src = source.get(c), sup = src && supportOf(src);
          if (!sup || !Array.isArray(c.pos)) return true;
          const cp = c.pos as Vec3, along = [0, 1, 2].reduce((n, k) => n + Math.abs(dir[k]!) * (sup.h[k]! + 1e-6), 0);
          // only small repeated details (sleepers, lane marks, rivets, windows): a big unit like a carriage may run past a short track
          const uh = halfExtents(src!), unit = 2 * Math.max(uh[0], uh[1], uh[2]);
          if (unit > 0.15 * 2 * along) return true;
          const d = [0, 1, 2].reduce((n, k) => n + (cp[k]! - sup.c[k]!) * dir[k]!, 0);
          if (Math.abs(d) <= along * 1.02) return true;
          trimmed++; return false;
        }) : made;
        if (trimmed) noteRepair({ kind: "fixed", message: `array of "${targets.map((t) => t.id).join(", ")}": ${trimmed} cop${trimmed === 1 ? "y" : "ies"} ran past the end of what ${targets.length === 1 ? "it sits" : "they sit"} on and ${trimmed === 1 ? "was" : "were"} dropped` });
        push(kept);
      } else if (kind === "grid") {
        const counts = Array.isArray(op.counts) ? op.counts : [3, 3], spacing = Array.isArray(op.spacing) ? op.spacing : [1, 1];
        const nx = Math.round(num(counts[0], 1, 12, 3)), nz = Math.round(num(counts[1], 1, 12, 3)), sx = num(spacing[0], 0.01, 100, 1), sz = num(spacing[1], 0.01, 100, 1);
        const made: Scene3DPart[] = [];
        let k = 0;
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
          if (i === 0 && j === 0) continue;
          k++;
          for (const t of targets) made.push(retag(translatedCopy(t, [sx * i, 0, sz * j]), t, k));
        }
        push(made);
      } else if (kind === "mirror") {
        const normal = op.plane === "xy" ? "z" : op.plane === "xz" ? "y" : op.plane === "yz" ? "x" : undefined;
        const axis = normal ?? axisOf(op.axis, "x"), i = AXES[axis];
        const reference = parts.find(p => p.id === op.about);
        if ((op.plane !== undefined && !normal) || (op.about !== undefined && (!reference || targets.some(t => t.parent !== reference.parent)))) {
          noteRepair({ kind: "lost", message: "Mirror requires xy, xz or yz and a reference in the same coordinate frame." });
          continue;
        }
        const c = (reference ? reference.pos?.[i] ?? 0 : vec(op.center)[i]) + num(op.offset, -500, 500, 0);
        const made: Scene3DPart[] = targets.map((t, k) => {
          const pos = [...((t.pos ?? [0, 0, 0]) as Vec3)] as Vec3;
          pos[i] = 2 * c - pos[i];
          const s = t.scale === undefined ? [1, 1, 1] : Array.isArray(t.scale) ? [...t.scale] : [t.scale, t.scale, t.scale];
          s[i] = -(s[i] ?? 1);
          const copy: Scene3DPart = { ...t, pos: roundVec(pos), scale: s as Vec3 };
          if (t.quat || t.rot) { const rq = reflectQuat(partQuat(t), i); copy.quat = [round(rq[0]), round(rq[1]), round(rq[2]), round(rq[3])]; delete copy.rot; }
          if (t.anim?.pivot) { const pv = [...t.anim.pivot] as Vec3; pv[i] = 2 * c - pv[i]; copy.anim = { ...t.anim, pivot: roundVec(pv) }; }
          const mirrored: Scene3DPart = { ...copy, id: uniqueId(t.id, 2 + k), group: op.group ? String(op.group) : (t.group ?? t.id) };
          delete mirrored.label;
          source.set(mirrored, t); flip.set(mirrored, i);
          return mirrored;
        });
        push(made);
      } else if (kind === "set") {
        for (const t of targets) {
          const patch = ctx.makePart({ ...t, ...(op as object), id: t.id, type: t.type, op: undefined }, 0);
          if (!patch) continue;
          for (const key of ["material", "color", "shader", "label", "group", "anim", "scale"] as const) {
            if (op[key] !== undefined && (patch as unknown as Record<string, unknown>)[key] !== undefined) (t as unknown as Record<string, unknown>)[key] = (patch as unknown as Record<string, unknown>)[key];
          }
        }
      } else if (kind === "delete") {
        const gone = new Set([...targets, ...descendants(parts, targets.map((t) => t.id))]);
        parts = parts.filter((p) => !gone.has(p));
      }
    } catch {
      /* a bad op is skipped; the rest of the stack still applies */
    }
  }
  return parts.slice(0, MAX_PARTS);
}
