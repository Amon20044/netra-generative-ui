/**
 * Bridges ordinary scene parts and the SDF kernel: turns a part (box, sphere, cylinder...) into an SDF node so parts can be combined with
 * boolean operators (union, subtract, intersect, smooth blends) and reshaped by modifiers (round, hollow, twist, taper...).
 * Everything here is plain data in, plain data out; the kernel (`sdf.js`) does the geometry in the browser.
 */
import { sanitizeSdf } from "./sdf.generated.js";
import type { Scene3DPart } from "./spec.js";

export type SdfNode = Record<string, unknown>;
type Vec3 = [number, number, number];

const n = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);

/** The part's own shape, centred at the origin, with no placement. Null when the part type has no SDF form (tube, lathe, extrude, arrow, plane, ring). */
export function partShape(p: Scene3DPart): SdfNode | null {
  const s = p.size ?? [];
  switch (p.type) {
    case "sdf":
      return (p.sdf as SdfNode | undefined) ?? null;
    case "mesh":
      // booleans use the primitive a mesh was made from (edits do not take part in SDF booleans)
      return p.base ? partShape({ ...p, type: p.base.type, size: p.base.size, edit: undefined } as Scene3DPart) : null;
    case "sphere":
      return { prim: "sphere", r: n(s[0], 1) };
    case "box": {
      const size = [n(s[0], 1), n(s[1], 1), n(s[2], 1)];
      const bevel = p.bevel === undefined ? 0.14 : p.bevel;
      return { prim: "box", size, round: Math.min(Math.min(...size) / 2, Math.min(...size) * 0.5 * Math.min(1, Math.max(0, bevel)) * 1.6, 0.18) };
    }
    case "pipe": {
      const r = n(s[0], 0.5), h = n(s[2], 1);
      return { op: "subtract", of: [{ prim: "cylinder", r, h }, { prim: "cylinder", r: Math.min(0.99 * r, n(s[1], 0.375)), h: h + 0.1 }] };
    }
    case "cylinder": {
      const rt = n(s[0], 0.5), rb = n(s[1], 0.5), h = n(s[2], 1);
      if (Math.abs(rt - rb) < 1e-6) return { prim: "cylinder", r: rt, h };
      // a frustum: a tapered round cone cut flat at both ends
      return { op: "intersect", of: [{ prim: "segment", a: [0, -h / 2, 0], b: [0, h / 2, 0], r1: rb, r2: rt }, { prim: "box", size: [Math.max(rt, rb) * 2.2, h, Math.max(rt, rb) * 2.2] }] };
    }
    case "capsule":
      return { prim: "capsule", r: n(s[0], 0.3), h: n(s[1], 1) };
    case "cone":
      return { prim: "cone", r: n(s[0], 0.5), h: n(s[1], 1) };
    case "torus":
      // SDF rings revolve about Y. The viewer's ring is in XY before the part transform.
      return { mod: "rotate", deg: [90, 0, 0], of: { prim: "torus", R: n(s[0], 1), r: n(s[1], 0.2) } };
    default:
      return null;
  }
}

/** Orientation as a rotate modifier (quaternion wins over euler, like everywhere else). */
function rotateOf(p: Scene3DPart, inner: SdfNode): SdfNode {
  if (p.quat && p.quat.length === 4) return { mod: "rotate", quat: p.quat, of: inner };
  if (p.rot && p.rot.some((v) => v !== 0)) return { mod: "rotate", deg: p.rot, of: inner };
  return inner;
}

/** The part as an SDF node in WORLD space: scale, then rotate, then translate (the same order the renderer applies them). */
export function partToSdf(p: Scene3DPart): SdfNode | null {
  const shape = partShape(p);
  if (!shape) return null;
  let node = shape;
  if (p.scale !== undefined) {
    const by = Array.isArray(p.scale) ? p.scale : [p.scale, p.scale, p.scale];
    if (by.some((v) => v !== 1)) node = { mod: "scale", by, of: node };
  }
  node = rotateOf(p, node);
  if (p.pos && p.pos.some((v) => v !== 0)) node = { mod: "translate", by: p.pos as Vec3, of: node };
  return node;
}

/** Apply a list of modifiers (each `{ mod: "shell", t: 0.05 }`) to a node, in order. Unknown ones are dropped. */
/** Most modifiers one part takes; later entries are not applied (and are reported). */
export const MAX_MODIFIERS = 12;

/** Whether one modifier entry is something the kernel can apply (a known "mod" with valid values). */
export function validModifier(m: unknown): boolean {
  if (!m || typeof m !== "object") return false;
  const wrapped = sanitizeSdf({ ...(m as object), of: { prim: "sphere", r: 1 } }) as SdfNode | null;
  return !!(wrapped && wrapped.mod);
}

export function applyModifiers(node: SdfNode, mods: unknown): SdfNode {
  let out = node;
  if (!Array.isArray(mods)) return out;
  for (const m of mods.slice(0, MAX_MODIFIERS)) {
    if (!validModifier(m)) continue;
    const wrapped = sanitizeSdf({ ...(m as object), of: out }) as SdfNode | null;
    if (wrapped && wrapped.mod) out = wrapped;
  }
  return out;
}
