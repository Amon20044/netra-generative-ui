/**
 * The next-generation Tesla Roadster (2028 reveal car), built from measured half-sections: L 4.64 m, W ~2.02 m, H 1.17 m.
 * Origin = the ground under the body's centre, +x forward, +z left, y up. Everything is in WORLD space and parented to the body, so
 * moving the body moves the car; the wheels, fans and thruster jets are separate rigid bodies with their own axes.
 *
 * Sections: [x, [[halfWidth, y] x 8]] bottom centre -> top centre: floor centre, floor edge, rocker, two-tone band, shoulder crease,
 * fender/belt ridge, hood|roof edge, centre. Matched to the reveal photos: the hood sits BELOW the fender ridges, visor nose, a black
 * band sweeping up to the rear haunch, a tall flat tail. Strips (j joins point j and j+1): 0 floor, 1-2 rocker, 3 two-tone band,
 * 4 flank, 5 shoulder (glass over the cabin), 6 roof/hood (glass canopy).
 *
 * Params: "ramp": true adds the curved test ramp and the stunt timeline (climb on fan suction, hang inverted, drop, roll upright on
 * cold-gas jets, land); "xray": true opens the body (ghosted shell) to show the 4680 pack, motors, suspension and tub.
 */
import type { Recipe } from "./recipes.js";

type V = [number, number, number];
type Part = Record<string, unknown>;

export const ROADSTER_SECTIONS: Array<[number, number[][]]> = [
  [-2.32, [[0, 0.34], [0.5, 0.34], [0.8, 0.4], [0.86, 0.52], [0.92, 0.78], [0.9, 0.88], [0.86, 0.9], [0, 0.9]]],
  [-2.25, [[0, 0.3], [0.56, 0.3], [0.88, 0.36], [0.94, 0.5], [0.99, 0.76], [0.97, 0.9], [0.9, 0.92], [0, 0.93]]],
  [-1.9, [[0, 0.2], [0.6, 0.2], [0.92, 0.27], [0.98, 0.56], [1.01, 0.72], [0.97, 0.9], [0.82, 0.95], [0, 0.97]]],
  [-1.4, [[0, 0.16], [0.62, 0.16], [0.93, 0.22], [0.99, 0.52], [1.02, 0.66], [0.97, 0.88], [0.7, 1.02], [0, 1.06]]],
  [-0.7, [[0, 0.15], [0.62, 0.15], [0.92, 0.2], [0.97, 0.44], [0.99, 0.6], [0.93, 0.86], [0.64, 1.12], [0, 1.17]]],
  [0.0, [[0, 0.15], [0.62, 0.15], [0.92, 0.2], [0.97, 0.38], [0.99, 0.6], [0.92, 0.86], [0.66, 1.08], [0, 1.14]]],
  [0.55, [[0, 0.15], [0.62, 0.15], [0.92, 0.2], [0.97, 0.34], [1.0, 0.62], [0.94, 0.82], [0.7, 0.82], [0, 0.82]]],
  [1.0, [[0, 0.15], [0.6, 0.15], [0.92, 0.2], [0.97, 0.31], [1.0, 0.62], [0.95, 0.8], [0.66, 0.74], [0, 0.73]]],
  [1.6, [[0, 0.15], [0.6, 0.15], [0.92, 0.2], [0.97, 0.28], [0.99, 0.6], [0.95, 0.74], [0.62, 0.66], [0, 0.65]]],
  [2.18, [[0, 0.16], [0.55, 0.16], [0.9, 0.2], [0.94, 0.28], [0.95, 0.5], [0.93, 0.58], [0.6, 0.56], [0, 0.55]]],
  [2.32, [[0, 0.18], [0.5, 0.18], [0.84, 0.22], [0.86, 0.3], [0.88, 0.46], [0.86, 0.5], [0.6, 0.5], [0, 0.49]]],
];

/** Wheel arches the lower body rises over (front, rear). */
const ARCHES = [{ x: 1.42, y: 0.37, r: 0.43 }, { x: -1.42, y: 0.37, r: 0.445 }];

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const v3 = (a: number, b: number, c: number): V => [r4(a), r4(b), r4(c)];

/** A cubic Bezier sampled at n+1 points (the wing's airfoil). */
function bezier(p0: number[], p1: number[], p2: number[], p3: number[], n: number): number[][] {
  const out: number[][] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    out.push([r4(a * p0[0]! + b * p1[0]! + c * p2[0]! + d * p3[0]!), r4(a * p0[1]! + b * p1[1]! + c * p2[1]! + d * p3[1]!)]);
  }
  return out;
}

export function roadsterRecipe(params: Record<string, unknown>): Recipe {
  const flag = (k: string) => [params[k], params[`${k}?`]].some((v) => v === true || v === "true");
  const ramp = flag("ramp"), xray = flag("xray");
  // On the ramp the car starts on the run-up, 14 m before the curve (the stunt timeline drives it from there).
  const X0 = ramp ? -14 : 0;
  const at = (x: number, y: number, z: number): V => v3(x + X0, y, z);
  const parts: Part[] = [];
  const add = (p: Part) => { parts.push(p); return p; };
  const body = { sections: ROADSTER_SECTIONS, arches: ARCHES, crease: 22, steps: 120, mono: 5 };
  const ghost = xray ? { material: "ghost" } : {};

  // ---- the body: one measured surface, split into its finishes (paint, canopy, two-tone band, carbon floor)
  add({ id: "body", group: "body", label: "Body", desc: "One lofted carbon-and-paint shell, measured from the reveal car: a visor nose, a hood below the fender ridges and a tall flat tail.", type: "loft", ...body, material: "pearl", ...ghost, pos: at(0, 0, 0),
    bands: [[3, 4, -2.15, 1.98], [4, 5], [5, 6, -9, -1.75], [5, 6, 0.5, 9], [6, 7, -9, -1.5], [6, 7, 0.6, 9]] });
  add({ id: "canopy", group: "canopy", label: "Glass canopy", desc: "A bronze-tinted glass canopy from the windscreen over the roof.", type: "loft", ...body, material: xray ? "ghost" : "canopy", parent: "body", pos: at(0, 0, 0), bands: [[5, 6, -1.75, 0.5], [6, 7, -1.5, 0.6]] });
  add({ id: "two-tone", group: "body", type: "loft", ...body, material: xray ? "ghost" : "trim", parent: "body", pos: at(0, 0, 0), caps: true, bands: [[1, 3], [3, 4, -9, -2.15], [3, 4, 1.98, 9]] });
  add({ id: "floor", group: "underbody", label: "Carbon underbody", desc: "A flat carbon floor: it seals the underside so the fans can pull a vacuum under the car.", type: "loft", ...body, material: "carbon", parent: "body", pos: at(0, 0, 0), bands: [[0, 1]] });

  // ---- nose and tail
  add({ id: "led-blade", group: "lights", label: "LED light blade", desc: "A single full-width light blade under the visor edge.", type: "box", size: [0.03, 0.028, 1.74], material: "led", parent: "body", pos: at(2.325, 0.465, 0) });
  add({ id: "fascia", group: "body", type: "box", size: [0.05, 0.12, 1.62], material: "trim", parent: "body", pos: at(2.27, 0.33, 0) });
  add({ id: "splitter", group: "aero", label: "Splitter", desc: "A carbon splitter: it starts the low-pressure zone under the car.", type: "box", size: [0.16, 0.025, 1.7], material: "carbon", parent: "body", pos: at(2.33, 0.17, 0) });
  add({ id: "tail-bar", group: "lights", type: "box", size: [0.03, 0.039, 1.86], material: "tail", parent: "body", pos: at(-2.335, 0.865, 0) });
  add({ id: "rear-panel", group: "body", type: "box", size: [0.04, 0.32, 1.7], material: "trim", parent: "body", pos: at(-2.33, 0.56, 0) });
  add({ id: "plate", group: "body", type: "box", size: [0.01, 0.09, 0.34], color: "#f4f4f0", parent: "body", pos: at(-2.345, 0.74, 0) });
  for (const s of [1, -1]) {
    const side = s > 0 ? "l" : "r";
    add({ id: `tail-fin-${side}`, group: "lights", type: "box", size: [0.03, 0.028, 0.2], material: "tail", parent: "body", pos: at(-2.3, 0.9, 0.95 * s), rot: [r4((-0.5 * s * 180) / Math.PI), 0, 0] });
    add({ id: `marker-front-${side}`, group: "lights", type: "box", size: [0.12, 0.03, 0.02], material: "amber", parent: "body", pos: at(1.8, 0.6, 1.0 * s) });
    add({ id: `marker-rear-${side}`, group: "lights", type: "box", size: [0.12, 0.03, 0.02], material: "tail", parent: "body", pos: at(-1.95, 0.74, 1.0 * s) });
  }
  for (let k = 0; k < 6; k++) add({ id: k ? `diffuser-${k + 1}` : "diffuser", group: "aero", ...(k ? {} : { label: "Diffuser" }), type: "box", size: [0.55, 0.16, 0.015], material: "trim", parent: "body", pos: at(-2.05, 0.2, -0.62 + k * 0.25) });

  // ---- swan-neck wing: an airfoil extruded across the tail, on two struts with carbon end plates
  const foil = [...bezier([0, 0], [0.1, 0.06], [0.35, 0.05], [0.5, 0], 10), ...bezier([0.5, 0], [0.35, -0.015], [0.1, -0.02], [0, 0], 10).slice(1, -1)];
  add({ id: "wing", group: "aero", label: "Swan-neck wing", desc: "A carbon wing hung from above (swan neck), so its clean underside does the work.", type: "extrude", points: foil, depth: 1.96, material: "carbon", parent: "body", pos: at(-2.32, 1.24, 0), rot: [0, 0, 4.58] });
  for (const s of [1, -1]) {
    add({ id: `wing-strut-${s > 0 ? "l" : "r"}`, group: "aero", type: "box", size: [0.05, 0.3, 0.03], material: "trim", parent: "body", pos: at(-2.08, 1.1, 0.42 * s), rot: [0, 0, -20] });
    add({ id: `end-plate-${s > 0 ? "l" : "r"}`, group: "aero", type: "box", size: [0.42, 0.12, 0.012], material: "carbon", parent: "body", pos: at(-2.1, 1.25, 0.99 * s) });
  }

  // ---- cold-gas thrusters: four rear ports + two small ones, four corner bells pointing down, two front yaw jets (10 in all)
  [-0.56, -0.2, 0.2, 0.56].forEach((z, k) => {
    add({ id: k ? `rear-nozzle-${k + 1}` : "rear-nozzle", group: "thrusters", ...(k ? {} : { label: "Cold-gas thrusters", desc: "Ten nozzles fed by carbon tanks of air at 10,000 psi: four at the rear, one pointing down at each corner, two at the front." }), type: "torus", size: [0.058, 0.012], axis: "x", material: "ti", parent: "body", pos: at(-2.352, 0.58, z) });
    add({ id: k ? `rear-throat-${k + 1}` : "rear-throat", group: "thrusters", type: "cylinder", size: [0.05, 0.05, 0.01], axis: "x", color: "#050506", parent: "body", pos: at(-2.351, 0.58, z) });
  });
  for (const z of [-0.8, 0.8]) add({ id: `rear-jet-${z > 0 ? "l" : "r"}`, group: "thrusters", type: "torus", size: [0.03, 0.007], axis: "x", material: "ti", parent: "body", pos: at(-2.352, 0.58, z) });
  // corner bells: a converging-diverging nozzle (lathe), throat at Mach 1, bell beyond it
  // [radius, y]: throat narrowing to 0.022 at y -0.112, bell opening to 0.078 at -0.30; the outer skin 0.012 thicker
  const bell = [[0.06, 0], [0.06, -0.08], [0.022, -0.112], [0.078, -0.3], [0.09, -0.3], [0.034, -0.112], [0.072, -0.08], [0.072, 0]];
  [[1.75, 0.62], [1.75, -0.62], [-1.85, 0.62], [-1.85, -0.62]].forEach(([x, z], k) => add({ id: k ? `corner-bell-${k + 1}` : "corner-bell", group: "thrusters", type: "lathe", points: bell, material: "ti", parent: "body", pos: at(x!, 0.32, z!), rot: [0, 0, 0] }));
  for (const z of [-0.5, 0.5]) add({ id: `yaw-jet-${z > 0 ? "l" : "r"}`, group: "thrusters", type: "torus", size: [0.03, 0.007], axis: "x", material: "ti", parent: "body", pos: at(2.3, 0.3, z) });

  // ---- underbody suction fans: four ducted fans, seven blades each, spinning on their own hubs
  [[0.65, 0.42], [0.65, -0.42], [-0.65, 0.42], [-0.65, -0.42]].forEach(([x, z], f) => {
    const id = `fan-${f + 1}`;
    add({ id: `${id}-duct`, group: "fans", ...(f ? {} : { label: "Suction fans", desc: "Four ducted fans pull air out from under the sealed floor: the pressure difference presses the car onto any surface." }), type: "torus", size: [0.2, 0.025], axis: "y", material: "ti", parent: "body", pos: at(x!, 0.125, z!) });
    add({ id: `fanhub-${f + 1}`, group: "fans", type: "cylinder", size: [0.035, 0.035, 0.03], material: "ti", parent: "body", pos: at(x!, 0.12, z!) });
    for (let b = 0; b < 7; b++) {
      const a = (b / 7) * Math.PI * 2;
      // the blade's pitch (0.5 rad about its own length) turned round the hub: q = q_y(a) q_x(0.5)
      const qy = [0, Math.sin(a / 2), 0, Math.cos(a / 2)], qx = [Math.sin(0.25), 0, 0, Math.cos(0.25)];
      const q = [qy[3]! * qx[0]! + qy[0]! * qx[3]! + qy[1]! * qx[2]! - qy[2]! * qx[1]!, qy[3]! * qx[1]! - qy[0]! * qx[2]! + qy[1]! * qx[3]! + qy[2]! * qx[0]!, qy[3]! * qx[2]! + qy[0]! * qx[1]! - qy[1]! * qx[0]! + qy[2]! * qx[3]!, qy[3]! * qx[3]! - qy[0]! * qx[0]! - qy[1]! * qx[1]! - qy[2]! * qx[2]!].map(r4);
      add({ id: `${id}-blade-${b + 1}`, group: "fans", type: "box", size: [0.17, 0.006, 0.045], material: "carbon", parent: `fanhub-${f + 1}`, pos: at(x! + 0.09 * Math.cos(a), 0.12, z! - 0.09 * Math.sin(a)), quat: q });
    }
  });

  // ---- wheels: lathe tyre, rim barrel, two-tone aero face with five twin blades, hub, brake rotor (all turn), caliper (fixed)
  const wheels: Array<{ id: string; x: number; s: number; R: number; rim: number; w: number }> = [
    { id: "fl", x: 1.42, s: 1, R: 0.37, rim: 0.28, w: 0.28 }, { id: "fr", x: 1.42, s: -1, R: 0.37, rim: 0.28, w: 0.28 },
    { id: "rl", x: -1.42, s: 1, R: 0.375, rim: 0.28, w: 0.34 }, { id: "rr", x: -1.42, s: -1, R: 0.375, rim: 0.28, w: 0.34 },
  ];
  for (const W of wheels) {
    const z = 0.86 * W.s, sw = W.w / 2, y = W.R, tyre = `tyre-${W.id}`;
    const prof: number[][] = [[W.rim - 0.01, -sw]];
    for (let i = 0; i <= 12; i++) { const a = -Math.PI / 2 + (Math.PI * i) / 12; prof.push([r4(W.rim + (W.R - W.rim) * (0.55 + 0.45 * Math.cos(a))), r4(sw * Math.sin(a) * 1.02)]); }
    prof.push([W.rim - 0.01, sw]);
    const first = W.id === "fl";
    add({ id: tyre, group: "wheels", ...(first ? { label: "Wheels", desc: "Aero wheels: a two-tone face with twin blades over red calipers; the rears are wider." } : {}), type: "lathe", points: prof, axis: "z", material: "rubber", parent: "body", pos: at(W.x, y, z) });
    add({ id: `rim-${W.id}`, group: "wheels", type: "cylinder", size: [W.rim * 0.98, W.rim * 0.98, W.w * 0.9], axis: "z", material: "ti", parent: tyre, pos: at(W.x, y, z) });
    add({ id: `face-${W.id}`, group: "wheels", type: "cylinder", size: [W.rim * 0.99, W.rim * 0.92, 0.03], axis: W.s > 0 ? "z" : "-z", material: "aero", parent: tyre, pos: at(W.x, y, z + sw * 0.75 * W.s) });
    for (let i = 0; i < 5; i++) {
      const deg = (i / 5) * 360;
      const blade = [[W.rim * 0.12, -0.012], [W.rim * 0.95, -0.05], [W.rim * 0.97, 0.012], [W.rim * 0.14, 0.02]].map(([a, b]) => [r4(a!), r4(b!)]);
      add({ id: `blade-${W.id}-${i + 1}`, group: "wheels", type: "extrude", points: blade, depth: 0.025, bevel: 0.006, material: "trim", parent: tyre, pos: at(W.x, y, z + sw * 0.78 * W.s), rot: [0, 0, r4(deg)] });
      add({ id: `blade-${W.id}-${i + 1}b`, group: "wheels", type: "extrude", points: blade, depth: 0.025, material: "trim", parent: tyre, pos: at(W.x, y, z + sw * 0.8 * W.s), rot: [0, 0, r4(deg + 18.33)], scale: [0.92, 0.7, 1] });
    }
    add({ id: `hub-${W.id}`, group: "wheels", type: "cylinder", size: [W.rim * 0.16, W.rim * 0.18, 0.06], axis: "z", material: "ti", parent: tyre, pos: at(W.x, y, z + sw * 0.85 * W.s) });
    add({ id: `rotor-${W.id}`, group: "brakes", ...(first ? { label: "Brake discs", desc: "Steel discs inside each wheel, gripped by red calipers." } : {}), type: "cylinder", size: [W.rim * 0.82, W.rim * 0.82, 0.03], axis: "z", material: "steel", parent: tyre, pos: at(W.x, y, z - 0.02 * W.s) });
    add({ id: `caliper-${W.id}`, group: "brakes", type: "box", size: [0.1, 0.24, 0.07], material: "caliper", parent: "body", pos: at(W.x - W.rim * 0.62, y + W.rim * 0.25, z + sw * 0.35 * W.s) });
  }

  // ---- what an X-ray shows: the 4680 pack, three motors with inverters, half-shafts, double wishbones, coil-overs, carbon tub, seats
  if (xray) {
    // a tube's points are in its own frame; the frame sits where the body's origin is
    const tube = (id: string, pts: number[][], r: number, material: string, extra: Part = {}) => add({ id, group: extra.group ?? "chassis", type: "tube", size: [r], points: pts.map(([a, b, c]) => v3(a!, b!, c!)), material, parent: "body", pos: at(0, 0, 0), ...extra });
    add({ id: "pack-tray", group: "battery", label: "4680 battery pack", desc: "Structural pack of 4680 cylindrical cells across the floor: the lowest, heaviest thing in the car.", type: "box", size: [2.1, 0.05, 1.3], material: "steel", parent: "body", pos: at(0, 0.18, 0) });
    // 960 cells (40 x 24, staggered), one generated mesh
    add({ id: "cells", group: "battery", type: "proc", material: "aluminium", parent: "body", pos: at(0, 0.24, 0),
      code: "const out=[];for(let i=0;i<40;i++)for(let k=0;k<24;k++)out.push(K.move(K.cyl(0.021,0.021,0.07,10),-1.0+i*0.0513+(k%2)*0.025-0.0,0,-0.6+k*0.052));return out;" });
    [[-1.42, 0.28], [-1.42, -0.28], [1.42, 0]].forEach(([x, z], k) => {
      add({ id: k ? `motor-${k + 1}` : "motor", group: "drive", ...(k ? {} : { label: "Electric motors", desc: "Three motors: two at the rear, one at the front, each with its own inverter." }), type: "cylinder", size: [0.13, 0.13, 0.26], axis: "z", material: "orange", parent: "body", pos: at(x!, 0.37, z!) });
      add({ id: k ? `inverter-${k + 1}` : "inverter", group: "drive", type: "box", size: [0.22, 0.08, 0.2], material: "ti", parent: "body", pos: at(x! + (x! > 0 ? -0.2 : 0.2), 0.52, z!) });
    });
    [[-1.42, 0.4, 0.8], [-1.42, -0.4, -0.8], [1.42, 0.14, 0.8], [1.42, -0.14, -0.8]].forEach(([x, z0, z1], k) => tube(k ? `half-shaft-${k + 1}` : "half-shaft", [[x!, 0.37, z0!], [x!, 0.37, z1!]], 0.025, "ti", { group: "drive" }));
    let n = 0;
    for (const x of [1.42, -1.42]) for (const s of [1, -1]) {
      n++;
      for (const [yy, dx] of [[0.22, 0.22], [0.55, 0.16]]) tube(`wishbone-${n}-${yy! < 0.3 ? "lo" : "hi"}`, [[x - dx!, yy!, 0.42 * s], [x, yy! + 0.02, 0.72 * s], [x + dx!, yy!, 0.42 * s]], 0.016, "ti", { group: "suspension", ...(n === 1 && yy! < 0.3 ? { label: "Double wishbones" } : {}) });
      add({ id: `spring-${n}`, group: "suspension", ...(n === 1 ? { label: "Coil-overs", desc: "A spring around a damper at each corner." } : {}), type: "spring", size: [0.055, 0.009, 0.42, 7], material: "red", parent: "body", pos: at(x, 0.51, 0.6 * s) });
      tube(`damper-${n}`, [[x, 0.28, 0.6 * s], [x, 0.76, 0.6 * s]], 0.018, "ti", { group: "suspension" });
    }
    for (const s of [1, -1]) {
      tube(`sill-${s > 0 ? "l" : "r"}`, [[-1.9, 0.3, 0.72 * s], [1.9, 0.3, 0.72 * s]], 0.035, "carbon", { ...(s > 0 ? { label: "Carbon tub", desc: "A carbon spaceframe: sills, cross members, a roll hoop and A-pillars." } : {}) });
      tube(`upper-rail-${s > 0 ? "l" : "r"}`, [[-1.8, 0.78, 0.7 * s], [-0.9, 0.95, 0.66 * s], [0.7, 0.8, 0.74 * s], [1.6, 0.62, 0.8 * s]], 0.03, "carbon");
      tube(`a-pillar-${s > 0 ? "l" : "r"}`, [[0.7, 0.3, 0.74 * s], [0.55, 0.8, 0.7 * s], [-0.2, 1.05, 0.45 * s]], 0.028, "carbon");
      add({ id: `seat-${s > 0 ? "l" : "r"}`, group: "cabin", ...(s > 0 ? { label: "Seats" } : {}), type: "box", size: [0.5, 0.08, 0.46], material: "trim", parent: "body", pos: at(-0.35, 0.37, 0.36 * s) });
      add({ id: `seat-back-${s > 0 ? "l" : "r"}`, group: "cabin", type: "box", size: [0.08, 0.62, 0.44], material: "trim", parent: "body", pos: at(-0.62, 0.65, 0.36 * s), rot: [0, 0, 16] });
    }
    [-1.8, -0.95, 0.7, 1.7].forEach((x, k) => tube(`cross-member-${k + 1}`, [[x, 0.3, -0.72], [x, 0.3, 0.72]], 0.03, "carbon"));
    tube("roll-hoop", [[-0.95, 0.3, 0.7], [-0.95, 1.0, 0.5], [-0.95, 1.08, 0], [-0.95, 1.0, -0.5], [-0.95, 0.3, -0.7]], 0.035, "carbon");
    [[-1.3, 0.28], [-1.3, -0.28], [1.3, 0]].forEach(([x, z], k) => tube(`hv-cable-${k + 1}`, [[x! * 0.5, 0.26, z! * 0.5], [x! * 0.85, 0.33, z!], [x!, 0.45, z!]], 0.014, "orange", { group: "drive" }));
  }

  // ---- the stunt: a curved steel ramp (a ribbon along an arc) on a frame, fan grip, release, cold-gas roll and landing
  let timeline: Record<string, unknown> | undefined;
  if (ramp) {
    add({ id: "ramp", type: "ribbon", label: "Curved ramp", desc: "A backward-curving half-pipe: the car climbs it until it is upside down.", role: "ground", size: [3.4, 0.25], material: "steel", color: "#8b95a5", points: [[-16, 0, 0], [-2, 0, 0], { arc: { center: [-2, 5, 0], radius: 5, from: -90, to: 150, axis: "z" } }] });
    add({ id: "beam", group: "frame", type: "box", size: [6.2, 0.3, 0.3], pos: [0.8, 10.3, -2.2], color: "#374151" });
    add({ id: "tower-b", group: "frame", type: "box", size: [0.35, 7.5, 0.35], pos: [3.6, 3.75, -2.2], color: "#374151" });
    add({ id: "brace-b", group: "frame", type: "box", size: [0.3, 10.5, 0.3], pos: [-2, 5.2, -2.2], color: "#374151" });
    // the jets: cold air (white, glowing) from the corner bells and the rear ports, shown only while they fire
    add({ id: "jet-down", group: "jets", label: "Cold-gas jets", desc: "Air expands from 10,000 psi through supersonic nozzles: it cools so fast that moisture freezes into a white cloud.", type: "cone", size: [0.5, 1.6], axis: "y", shader: "glow", color: "#e0f2fe", parent: "body", pos: at(0, -0.6, 0) });
    add({ id: "jet-rear", group: "jets", type: "cone", size: [0.35, 1.4], axis: "-z", shader: "glow", color: "#e0f2fe", parent: "body", pos: at(0, 0.45, -1.8) });
    add({ id: "suction", group: "grip", label: "Suction", type: "arrow", dir: [0, -0.7, 0], color: "#38bdf8", parent: "body", pos: at(0, 0.2, 0) });
    add({ id: "thrust", group: "push", label: "Thrust", type: "arrow", dir: [0, 1.4, 0], color: "#f97316", parent: "body", pos: at(0, 1.2, 0) });
    timeline = { duration: 14, loop: false, tracks: [
      { target: "body", path: "@ramp", ride: 0.615, forward: "x", faceUntil: 0.85, keys: [{ t: 0, along: 0, pos: [0, 0, 0], rot: [0, 0, 0] }, { t: 3, along: 0.4, ease: "in" }, { t: 7, along: 0.85, ease: "linear" }, { t: 9, along: 0.85, pos: [0, 0, 0], rot: [0, 0, 0] }, { t: 10.4, pos: [-1.6, -4.4, 0], ease: "in" }, { t: 11.2, rot: [180, 0, 0], ease: "inout" }, { t: 12.2, pos: [-2.5, -8.77, 0], ease: "out" }] },
      { target: "grip", keys: [{ t: 0, opacity: 0 }, { t: 2.6, opacity: 0 }, { t: 3.2, opacity: 1 }, { t: 8.8, opacity: 1 }, { t: 9.2, opacity: 0 }] },
      { target: "jets", keys: [{ t: 0, opacity: 0 }, { t: 9.3, opacity: 0 }, { t: 9.6, opacity: 0.9 }, { t: 12.0, opacity: 0.9 }, { t: 12.5, opacity: 0 }] },
      { target: "push", keys: [{ t: 0, opacity: 0 }, { t: 9.4, opacity: 0 }, { t: 9.8, opacity: 1 }, { t: 12.0, opacity: 1 }, { t: 12.6, opacity: 0 }] },
    ] };
  }

  return {
    space: "world",
    view: ramp ? "front" : "iso",
    // on the ramp the car is small and the story is the motion: the timed narration names each part as it acts
    ...(ramp ? {} : { labels: "callout" as const }),
    always: !ramp,
    ...(timeline ? { timeline } : {}),
    ...(ramp ? { environment: { sky: "#0b1020", stars: true, ground: "#1d222b" }, steps: ROADSTER_RAMP_STEPS } : {}),
    rig: [{ turn: "tyre-*", axis: "z", speed: 2.2 }, { turn: "fanhub-*", axis: "y", speed: 9 }],
    materials: {
      pearl: { color: "#e9ecef", roughness: 0.28, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 },
      canopy: { color: "#3d2a14", roughness: 0.04, metalness: 0.75, clearcoat: 1 },
      trim: { color: "#0d0f13", roughness: 0.42, metalness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.2 },
      carbon: { color: "#16181d", roughness: 0.55, metalness: 0.3 },
      ti: { color: "#a7adb8", roughness: 0.3, metalness: 1 },
      led: { color: "#ffffff", emissive: 3 },
      tail: { color: "#ff1a3c", emissive: 2.4 },
      amber: { color: "#ffa21a", emissive: 2 },
      aero: { color: "#3a3e46", roughness: 0.3, metalness: 0, clearcoat: 1 },
      caliper: { color: "#c41a23", roughness: 0.3, clearcoat: 1 },
      ...(xray ? { ghost: { color: "#cfd6df", opacity: 0.14, roughness: 0.1 } } : {}),
    },
    parts,
    ops: [],
  } as Recipe;
}

/** Narration timed to the stunt timeline (used when the scene brings no steps of its own). */
export const ROADSTER_RAMP_STEPS = [
  { at: 0, title: "The approach", text: "A driverless Roadster rolls toward a towering curved ramp.", focus: "body" },
  { at: 3, title: "Fans grip", text: "Four underbody fans pull air from under the sealed floor: the pressure difference presses the car onto the ramp.", focus: "fans" },
  { at: 5.4, title: "Straight up", text: "It climbs until it points at the sky, held on by suction alone.", focus: "fans" },
  { at: 7, title: "Upside down", text: "Past the top it hangs inverted: the fans now hold the whole car up.", focus: "underbody" },
  { at: 9, title: "Let go", text: "The fans stop and it falls, upside down.", focus: "body" },
  { at: 9.6, title: "Roll and brake", text: "Cold-gas nozzles fire air at 10,000 psi: the jets roll it upright and slow the fall.", focus: "thrusters" },
  { at: 12.2, title: "Touchdown", text: "It lands on its wheels. Every bit of that thrust was compressed air; nothing burned.", focus: "wheels" },
];
