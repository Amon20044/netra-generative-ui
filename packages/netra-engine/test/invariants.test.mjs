// Invariants of the 3D scene compiler. Each one is a property of the language, checked on many generated scenes, never on one picked
// example: names carry no meaning, declaration order does not matter, moving the whole scene moves every part by the same amount, the
// hierarchy composes exactly as three.js Object3D does, "local" and "world" authoring of the same object agree, anchors and mates land
// where they say, and normalising twice changes nothing. Scenes come from a seeded generator so a failure is reproducible.
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { normalizeScene3D, normalizeScene3DReport, measureScene, diffParts, normalizeLive } from "../dist/index.js";

const DEG = Math.PI / 180;
let seed = 20261214;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const range = (lo, hi) => +(lo + rnd() * (hi - lo)).toFixed(3);
const pickOne = (list) => list[Math.floor(rnd() * list.length)];
const vec = (s = 2) => [range(-s, s), range(-s, s), range(-s, s)];
const angles = () => [range(-180, 180), range(-180, 180), range(-180, 180)];
const byId = (spec) => new Map(spec.parts.map((p) => [p.id, p]));
const quatOf = (p) => p.quat ?? new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]).map((v) => v * DEG))).toArray();
const closeV = (a, b, eps, msg) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= eps), `${msg}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
const sameRot = (a, b, eps, msg) => assert.ok(Math.abs(Math.abs(a.reduce((s, v, i) => s + v * b[i], 0)) - 1) <= eps, `${msg}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
const TYPES = ["box", "cylinder", "sphere", "cone", "capsule", "torus"];
// names that would tempt a heuristic: none of them may change anything
const LOADED = ["wheel", "blade", "propeller", "glass", "floor", "ground", "sky", "door", "hinge", "fan", "rotor", "pedal", "crank", "casing", "duct", "vessel", "hub", "arm", "leg", "wing"];

/** A random authored scene: a few roots, children in parent-local numbers, parts placed by anchors, spans, a radial op and a rig. */
function scene(n = 14) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const id = `p${i}`, type = pickOne(TYPES);
    const size = type === "sphere" ? [range(0.1, 0.6)] : type === "torus" ? [range(0.3, 0.8), range(0.05, 0.15)] : type === "capsule" ? [range(0.1, 0.3), range(0.4, 1.2)] : [range(0.2, 1), range(0.2, 1), range(0.2, 1)];
    const part = { id, type, size };
    const kind = i < 3 ? "root" : pickOne(["child", "child", "child", "at", "span"]);
    const other = `p${Math.floor(rnd() * i)}`;
    if (kind === "root") Object.assign(part, { pos: vec(3), rot: angles() });
    else if (kind === "child") Object.assign(part, { parent: other, pos: vec(1), rot: angles() });
    else if (kind === "at") Object.assign(part, { at: `@${other}.${pickOne(["top", "bottom", "left", "right", "front", "back", "center"])}`, rot: angles() });
    else Object.assign(part, { type: "cylinder", size: [0.05, 0.05, 1], span: [`@${other}.center`, `@p${Math.floor(rnd() * i)}.top`] });
    parts.push(part);
  }
  // a hub with a blade under it, repeated round the hub, turned by a rig about the hub's centre
  parts.push({ id: "hub", type: "cylinder", size: [0.2, 0.2, 0.2], parent: "p0", pos: [0, 1, 0], axis: "z" });
  parts.push({ id: "vane", type: "box", size: [0.08, 0.6, 0.02], parent: "hub", pos: [0, 0.45, 0] });
  return { parts, ops: [{ op: "radial", of: "vane", count: 4, axis: "z" }], rig: [{ turn: "hub", at: "@hub.center", axis: "z", speed: 2 }] };
}

const placed = (spec) => spec.parts.map((p) => ({ type: p.type, size: p.size, pos: p.pos ?? [0, 0, 0], quat: quatOf(p), anim: p.anim ? { pivot: p.anim.pivot, axisVec: p.anim.axisVec, speed: p.anim.speed } : null }));

/** Rename every id (and every reference to it) through `map`. */
function renamed(raw, map) {
  const ref = (v) => (typeof v === "string" ? v.replace(/@([a-z0-9_-]+)/g, (_, id) => `@${map(id)}`) : v);
  return {
    ...raw,
    parts: raw.parts.map((p) => ({ ...p, id: map(p.id), ...(p.parent ? { parent: map(p.parent) } : {}), ...(p.at ? { at: ref(p.at) } : {}), ...(p.span ? { span: p.span.map(ref) } : {}) })),
    ops: raw.ops.map((o) => ({ ...o, of: map(o.of) })),
    rig: raw.rig.map((r) => ({ ...r, turn: map(r.turn), at: ref(r.at) })),
  };
}

test("invariant: names carry no meaning (the same scene under loaded or arbitrary names builds identically)", () => {
  for (let k = 0; k < 25; k++) {
    const raw = scene();
    const base = normalizeScene3D(raw);
    for (const map of [(id) => `${pickOne(LOADED)}-${id}`, (id) => `zz${id.split("").reverse().join("")}`]) {
      const names = new Map();
      const fixed = (id) => names.get(id) ?? (names.set(id, map(id)), names.get(id));
      const other = normalizeScene3D(renamed(raw, fixed));
      assert.deepEqual(placed(other), placed(base), `scene ${k}: renaming changed the geometry`);
    }
  }
});

test("invariant: declaration order does not matter (dependency order decides, not the order parts are written)", () => {
  for (let k = 0; k < 25; k++) {
    const raw = scene();
    const base = byId(normalizeScene3D(raw));
    const shuffled = { ...raw, parts: [...raw.parts].sort(() => rnd() - 0.5) };
    const other = byId(normalizeScene3D(shuffled));
    assert.equal(other.size, base.size);
    for (const [id, p] of base) {
      const q = other.get(id);
      assert.ok(q, `scene ${k}: ${id} missing after reordering`);
      closeV(q.pos ?? [0, 0, 0], p.pos ?? [0, 0, 0], 1e-4, `scene ${k} ${id} pos`);
      sameRot(quatOf(q), quatOf(p), 1e-4, `scene ${k} ${id} rotation`);
    }
  }
});

test("invariant: moving every root by T moves every part, pivot and anchor by exactly T and turns nothing", () => {
  for (let k = 0; k < 25; k++) {
    const raw = scene(), T = vec(5);
    const moved = { ...raw, parts: raw.parts.map((p) => (p.parent || p.at || p.span ? p : { ...p, pos: p.pos.map((v, i) => v + T[i]) })) };
    const a = byId(normalizeScene3D(raw)), b = byId(normalizeScene3D(moved));
    for (const [id, p] of a) {
      const q = b.get(id);
      closeV(q.pos ?? [0, 0, 0], (p.pos ?? [0, 0, 0]).map((v, i) => v + T[i]), 2e-4, `scene ${k} ${id} pos`);
      sameRot(quatOf(q), quatOf(p), 1e-4, `scene ${k} ${id} rotation`);
      if (p.anim?.pivot) closeV(q.anim.pivot, p.anim.pivot.map((v, i) => v + T[i]), 2e-4, `scene ${k} ${id} pivot`);
    }
  }
});

test("invariant: the hierarchy composes exactly as three.js Object3D (positions and rotations, any depth, any angles)", () => {
  for (let k = 0; k < 40; k++) {
    const n = 12, parts = [];
    for (let i = 0; i < n; i++) parts.push({ id: `n${i}`, type: "box", size: [0.3, 0.3, 0.3], pos: vec(2), rot: angles(), ...(i ? { parent: `n${Math.floor(rnd() * i)}` } : {}) });
    const spec = byId(normalizeScene3D({ parts }));
    const nodes = new Map();
    const root = new THREE.Object3D();
    for (const p of parts) {
      const o = new THREE.Object3D();
      o.position.set(...p.pos);
      o.rotation.set(...p.rot.map((v) => v * DEG)); // three.js default order XYZ, the language's documented order
      (p.parent ? nodes.get(p.parent) : root).add(o);
      nodes.set(p.id, o);
    }
    root.updateMatrixWorld(true);
    for (const p of parts) {
      const o = nodes.get(p.id), wp = new THREE.Vector3(), wq = new THREE.Quaternion();
      o.getWorldPosition(wp); o.getWorldQuaternion(wq);
      closeV(spec.get(p.id).pos ?? [0, 0, 0], wp.toArray(), 2e-4, `tree ${k} ${p.id} position vs Object3D`);
      sameRot(quatOf(spec.get(p.id)), wq.toArray(), 1e-4, `tree ${k} ${p.id} rotation vs Object3D`);
    }
  }
});

test("invariant: the same object written in local offsets or in world positions builds the same scene", () => {
  for (let k = 0; k < 30; k++) {
    const n = 10, local = [];
    for (let i = 0; i < n; i++) local.push({ id: `n${i}`, type: pickOne(TYPES), size: [0.3, 0.4, 0.5], pos: vec(2), rot: angles(), ...(i ? { parent: `n${Math.floor(rnd() * i)}` } : {}) });
    const a = normalizeScene3D({ parts: local });
    // the world form: every part where it ends up, with its world rotation, and the same parents
    const W = byId(a);
    const world = local.map((p) => ({ ...p, pos: W.get(p.id).pos ?? [0, 0, 0], quat: quatOf(W.get(p.id)), rot: undefined }));
    const b = byId(normalizeScene3D({ space: "world", parts: world }));
    // the world form is built from stored output (quaternions kept to 5 decimals), so a deep chain carries up to ~1e-3 of rounding
    for (const [id, p] of W) {
      closeV(b.get(id).pos ?? [0, 0, 0], p.pos ?? [0, 0, 0], 1e-3, `scene ${k} ${id} pos`);
      sameRot(quatOf(b.get(id)), quatOf(p), 1e-4, `scene ${k} ${id} rotation`);
      assert.equal(b.get(id).parent, p.parent, `scene ${k} ${id} keeps its parent`);
    }
  }
});

test("invariant: an \"at\" part's centre is its anchor point, a span runs exactly between its ends, and a mate seats one anchor on another", () => {
  const ANCHORS = ["top", "bottom", "left", "right", "front", "back", "center", "start", "end"];
  for (let k = 0; k < 40; k++) {
    const base = { id: "base", type: pickOne(["box", "cylinder", "cone"]), size: [range(0.3, 1.5), range(0.3, 1.5), range(0.3, 1.5)], pos: vec(3), rot: angles() };
    const anchor = pickOne(ANCHORS);
    const spec = normalizeScene3D({ parts: [base,
      { id: "probe", type: "sphere", size: [0.05], at: `@base.${anchor}` },
      { id: "rod", type: "cylinder", size: [0.03, 0.03, 1], span: ["@base.top", [range(-3, 3), range(4, 6), range(-3, 3)]] },
      { id: "cap", type: "box", size: [0.2, 0.1, 0.2], mate: { target: `@base.${anchor}`, source: "bottom" } },
    ] });
    const m = Object.fromEntries(measureScene(spec, ["base", "probe", "rod", "cap"]).map((x) => [x.id, x]));
    const P = byId(spec);
    const want = m.base.anchors?.[anchor] ?? null;
    if (want) closeV(P.get("probe").pos, want, 2e-3, `scene ${k}: probe on base.${anchor}`);
    const span = normalizeScene3D({ parts: [base, { id: "rod", type: "cylinder", size: [0.03, 0.03, 1], span: [[0, 0, 0], [1, 2, 2]] }] });
    const r = measureScene(span, ["rod"])[0];
    closeV(r.start, [0, 0, 0], 2e-3, `scene ${k}: span start`); closeV(r.end, [1, 2, 2], 2e-3, `scene ${k}: span end`);
    if (want && m.cap.anchors?.bottom) closeV(m.cap.anchors.bottom, want, 3e-3, `scene ${k}: cap's bottom seated on base.${anchor}`);
  }
});

test("invariant: normalising twice changes nothing, and the stored graph rebuilds the same scene", () => {
  for (let k = 0; k < 25; k++) {
    const raw = scene();
    const once = normalizeScene3D(raw);
    const twice = normalizeScene3D(once);
    assert.equal(JSON.stringify(twice), JSON.stringify(once), `scene ${k}`);
    const world = normalizeScene3D({ ...raw, space: "world" });
    assert.equal(JSON.stringify(normalizeScene3D(world)), JSON.stringify(world), `scene ${k} (world)`);
  }
});

test("invariant: a broken reference is reported and drops exactly what depends on it, never more, never a guess", () => {
  for (let k = 0; k < 25; k++) {
    const raw = scene();
    const victim = raw.parts[3 + Math.floor(rnd() * (raw.parts.length - 5))];
    const broken = { ...raw, parts: raw.parts.map((p) => (p === victim ? { ...p, parent: "missing", at: undefined, span: undefined, pos: [0, 0, 0] } : p)) };
    const r = normalizeScene3DReport(broken);
    const kept = new Set(r.spec.parts.map((p) => p.id));
    assert.ok(!kept.has(victim.id), `scene ${k}: ${victim.id} is not drawn`);
    assert.ok(r.repairs.some((x) => x.kind === "lost" && x.id === victim.id), `scene ${k}: ${victim.id} is reported`);
    const full = byId(normalizeScene3D(raw));
    // every part that does not depend on the victim is built exactly as before
    const dependsOn = (id, seen = new Set()) => { if (id === victim.id) return true; if (seen.has(id)) return false; seen.add(id); const p = raw.parts.find((q) => q.id === id); if (!p) return false; const refs = [p.parent, ...(typeof p.at === "string" ? [p.at] : []), ...(p.span ?? [])].filter((v) => typeof v === "string").map((v) => v.replace(/^@/, "").split(".")[0]); return refs.some((x) => dependsOn(x, seen)); };
    for (const p of raw.parts) if (!dependsOn(p.id)) {
      assert.ok(kept.has(p.id), `scene ${k}: ${p.id} does not depend on ${victim.id} and must survive`);
      closeV(byId(r.spec).get(p.id).pos ?? [0, 0, 0], full.get(p.id).pos ?? [0, 0, 0], 1e-6, `scene ${k}: ${p.id} unchanged`);
    }
  }
});

test("invariant: streaming parity (replaying the live diffs of every prefix ends exactly at the final scene)", () => {
  for (let k = 0; k < 15; k++) {
    const raw = scene();
    const sent = new Map();
    for (let i = 1; i <= raw.parts.length; i++) diffParts(sent, normalizeLive(raw.parts.slice(0, i), [], undefined) ?? []);
    const finalLive = normalizeLive(raw.parts, raw.ops, undefined);
    diffParts(sent, finalLive);
    const full = normalizeScene3D({ parts: raw.parts, ops: raw.ops });
    assert.deepEqual(finalLive.map((p) => p.id).sort(), [...sent.keys()].sort(), `scene ${k}: the viewer holds every part`);
    assert.deepEqual(finalLive, full.parts, `scene ${k}: the live result is the final scene`);
    for (const p of full.parts) assert.deepEqual(sent.get(p.id), p, `scene ${k}: ${p.id} as the viewer last saw it`);
  }
});
