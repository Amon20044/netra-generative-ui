/**
 * Recipes: whole assets expressed as parts + ops. They are the proof that the
 * operator stack is enough to build real machines: a propeller is one blade and a
 * `radial`, a train repeats wheelsets on a shared gauge, a Falcon 9 is one engine
 * and one `ring`. They run through the same normalizer as model-written scenes, so
 * what a model can build and what ships built-in are the same language.
 */
import { wheelset } from "./wheelset.js";
import { roadsterRecipe } from "./roadster.js";
import type { Scene3DPart } from "./spec.js";

export interface Recipe {
  parts: Array<Record<string, unknown>>;
  ops: Array<Record<string, unknown>>;
  view?: "iso" | "front" | "side" | "top" | "back";
  /** Parts keep animating (orbits, spins) without needing a nudge. */
  always?: boolean;
  /** "world": every part's numbers are where it is in the world; "parent" only says what follows what (converted when normalised). */
  space?: "world";
  /** A default animation (a scene's own timeline replaces it). */
  timeline?: Record<string, unknown>;
  /** Label style: anatomy diagrams use `callout` (columns with leader lines). */
  labels?: "all" | "callout";
  height?: number;
  /** No contact shadow: the subject floats (organs, cells, aircraft). */
  floor?: boolean;
  /** Named materials the parts use (same shape as a scene's `materials`); a scene's own definitions win. */
  materials?: Record<string, Record<string, unknown>>;
  /** Motion (same shape as a scene's `rig`); a scene's own rig replaces it. */
  rig?: Array<Record<string, unknown>>;
  /** A setting (sky, stars, ground) used when the scene brings none. */
  environment?: Record<string, unknown>;
  /** Narration timed to the recipe's own timeline, used when the scene brings no steps. */
  steps?: Array<Record<string, unknown>>;
}

export type RecipeBuilder = (params: Record<string, unknown>) => Recipe;

const clampInt = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

type V = [number, number, number];
export const RECIPES: Record<string, RecipeBuilder> = {
  propeller: (p) => {
    const blades = clampInt(p.blades, 2, 8, 3);
    return {
      floor: false,
      view: "iso",
      always: true,
      parts: [
        { id: "shaft", group: "shaft", label: "Shaft", type: "cylinder", size: [0.12, 0.12, 2.4], pos: [0, -0.9, 0], material: "dark" },
        { id: "hub", group: "hub", label: "Hub", type: "sphere", size: [0.38], pos: [0, 0.3, 0], material: "metal", scale: [1, 0.8, 1] },
        { id: "spinner", group: "hub", type: "cone", size: [0.3, 0.55], pos: [0, 0.72, 0], material: "red" },
        { id: "blade", group: "blades", label: "Blades", type: "box", size: [1.7, 0.05, 0.36], pos: [1.15, 0.3, 0], rot: [16, 0, 0], color: "#ff7a3d", anim: { type: "spin", axis: "y", speed: 7, pivot: [0, 0.3, 0] } },
      ],
      ops: [{ op: "radial", of: "blade", count: blades, axis: "y", center: [0, 0.3, 0] }],
    };
  },
  train: (p) => {
    // A short default consist keeps wheel and cab details readable on a phone.
    const cars = clampInt(p.cars, 1, 4, 1);
    const gauge = 1.32, length = 6.2 + 3.1 * cars, start = -4;
    const navy = "#29394f", red = "#af3832", brass = "#e7b451", glass = "#a3cada";
    const box = (id: string, group: string, size: number[], pos: number[], color: string) =>
      ({ id, group, type: "box", pos, size, color });
    const drum = (id: string, r: number, h: number, x: number, y: number, color: string, upright = false) =>
      ({ id, group: "locomotive", type: "cylinder", pos: [x, y, 0], size: [r, r, h], rot: upright ? [0,0,0] : [0,0,90], color });
    // Author one side of one wheelset. Array the axles, then mirror every tread about the track centre.
    const drive = wheelset("wheel",[-.94,0,0],.42,gauge,-1.26).slice(0,4);
    const coach = wheelset("car-wheel",[3.35-.775,0,0],.36,gauge,-1.26).slice(0,2);
    const parts: Recipe["parts"] = [
      { ...box("locomotive", "locomotive", [3.48,.18,1.17], [0,.84,0], navy), label: "Locomotive", desc: "The frame supports the boiler and the cab above the axles." },
      drum("boiler", .49, 2.26, -.52, 1.42, navy),
      drum("door", .44, .1, -1.67, 1.42, "#526074"),
      drum("lamp", .14, .12, -1.74, 1.42, brass),
      ...[-1.53,-.97,-.41,.15].map((x,i) => drum("band-"+i,.505,.035,x,1.42,brass)),
      drum("stack",.14,.57,-1.33,2.12,navy,true),
      drum("rim",.19,.09,-1.33,2.42,navy,true),
      drum("dome",.18,.26,-.56,1.99,brass,true),
      box("cab","locomotive",[1.12,1.43,1.26],[1.08,1.645,0],red),
      box("roof","locomotive",[1.36,.1,1.45],[1.08,2.41,0],navy),
      box("cab-window","locomotive",[.7,.49,1.27],[1.08,1.92,0],glass),
      ...drive, ...coach,
      { ...box("rail","track",[length,.08,.1],[start + length/2,-.04,gauge/2],"#8893a2"), material: "metal", label: "Track", desc: "Gauge is the distance between the two rail centre lines in this model." },
      box("sleeper","track",[.17,.08,1.8],[start+length/48,-.12,0],"#795645"),
    ];
    Object.assign(parts.find(t => t.id === "wheel")!, { label: "Wheels", desc: "Each centre sits one radius above its rail. Follow the brass pin to see the rotation." });
    const x = 3.35;
    const carriage: Recipe["parts"] = [
      { ...box("car","cars",[2.78,1.22,1.17],[x,1.3,0],"#1c7779"), label: "Carriages" },
      box("roof-car","roofs",[2.87,.12,1.31],[x,1.97,0],navy),
      box("coupler","couplers",[.43,.12,.23],[x-1.55,.81,0],navy),
      ...[-.88,0,.88].map((dx,k) => box("window-"+k,"windows",[.64,.46,1.18],[x+dx,1.5,0],glass)),
    ];
    // The two bogies, their axles, windows and roof are copied WITH their coach.
    // Author in world coordinates once. The normalizer stores the local graph for later edits.
    const rolling = (part: Record<string,unknown>) => {
      const anim = part.anim as Record<string,unknown> | undefined;
      if (anim) part.anim = { ...anim, rollRadius: String(part.id).startsWith("car-") ? .36 : .42 };
    };
    const rig = [...parts,...carriage];
    for (const part of rig) {
      const id = String(part.id);
      if (part.group === "track") {
        Object.assign(part,{role:"ground", entity:id === "rail" ? "track/rails" : "track/sleepers"});
      } else if (id === "locomotive") part.entity = "train/engine";
      else if (id === "car") Object.assign(part,{entity:"train/carriages", parent:"locomotive"});
      else part.parent = carriage.includes(part) || coach.includes(part) ? "car" : "locomotive";
      rolling(part);
    }
    rig.push({...box("ballast","ballast",[length,.12,2.1],[start+length/2,-.22,0],"#4c515b"),entity:"ground",role:"ground"});
    return { space:"world", view: "front", always: true, parts:rig,
      timeline:{duration:6,loop:true,tracks:[{target:"train",keys:[
        {t:0,pos:[0,0,0]},{t:3,pos:[-1.8,0,0]},{t:6,pos:[0,0,0]}
      ]}]}, ops: [
      ...drive.map(p => ({op:"array",of:p.id,count:3,offset:[.94,0,0]})),
      ...coach.map(p => ({op:"array",of:p.id,count:2,offset:[1.55,0,0]})),
      {op:"mirror",of:"wheels",plane:"xy"},
      {op:"mirror",of:"faces",plane:"xy"},
      ...(cars>1 ? [{op:"array",of:"car",count:cars,offset:[3.1,0,0]}] : []),
      { op: "mirror", of: "rail", axis: "z" },
      { op: "array", of: "sleeper", count: 24, offset: [length/24,0,0] },
    ] };
  },
  "falcon-9": (p) => {
    const legs = clampInt(p.legs, 3, 6, 4);
    return {
      view: "front",
      always: true,
      // A real hierarchy: everything bolted to the first stage moves with it (stage separation, landing), the fairing rides the second stage.
      parts: [
        { id: "stage-1", group: "first-stage", label: "First stage", type: "cylinder", size: [0.5, 0.5, 5], pos: [0, 2.5, 0], material: "white" },
        { id: "interstage", parent: "stage-1", group: "interstage", label: "Interstage", type: "cylinder", size: [0.52, 0.52, 0.34], pos: [0, 2.67, 0], material: "dark" },
        { id: "stage-2", group: "second-stage", label: "Second stage", type: "cylinder", size: [0.5, 0.5, 2.2], pos: [0, 6.44, 0], material: "white" },
        { id: "fairing", parent: "stage-2", group: "fairing", label: "Fairing", type: "lathe", points: [[0, 0], [0.5, 0], [0.5, 0.5], [0.34, 1.3], [0, 1.9]], pos: [0, 1.11, 0], material: "white" },
        { id: "engine-center", parent: "stage-1", group: "engines", label: "Merlin engines", type: "cylinder", size: [0.09, 0.17, 0.4], pos: [0, -2.7, 0], material: "metal" },
        { id: "engine", parent: "stage-1", group: "engines", type: "cylinder", size: [0.09, 0.17, 0.4], pos: [0.3, -2.7, 0], material: "metal" },
        { id: "exhaust", parent: "stage-1", group: "exhaust", label: "Exhaust", type: "cone", size: [0.3, 1.6], pos: [0, -3.6, 0], rot: [180, 0, 0], shader: "flame", from: -0.8, to: 0.8, anim: { type: "pulse", amp: 0.1, speed: 14 } },
        { id: "leg", parent: "stage-1", group: "legs", label: "Landing legs", type: "box", size: [0.06, 1.6, 0.1], pos: [0.62, -1.95, 0], rot: [0, 0, -16], color: "#fbbf24" },
        { id: "grid-fin", parent: "stage-1", group: "grid-fins", label: "Grid fins", type: "box", size: [0.4, 0.04, 0.32], pos: [0.64, 2.35, 0], material: "dark" },
        { id: "stripe", parent: "stage-1", group: "first-stage", type: "cylinder", size: [0.505, 0.505, 0.3], pos: [0, 0.9, 0], color: "#e11d48" },
      ],
      ops: [
        { op: "ring", of: "engine", count: 8, radius: 0.3, axis: "y", faceOut: false, group: "engines" },
        { op: "radial", of: "leg", count: legs, axis: "y" },
        { op: "radial", of: "grid-fin", count: 4, axis: "y", start: 45 },
      ],
    };
  },
};

RECIPES.mitochondria = () => ({
  floor: false,
  view: "front",
  always: true,
  labels: "callout",
  height: 420,
  parts: [
    { id: "outer", group: "outer-membrane", label: "Outer membrane", type: "sphere", size: [1], scale: [2.6, 1.15, 1.15], shader: "membrane", color: "#ff9a52" },
    { id: "matrix", group: "matrix", label: "Matrix", type: "sphere", size: [1], scale: [2.25, 0.86, 0.86], shader: "fresnel-glow", color: "#ffd08a" },
    { id: "crista", group: "cristae", label: "Cristae (inner folds)", type: "tube", size: [0.05], points: [[-1.7, 0, 0.2], [-1.4, 0.34, 0.2], [-1.1, -0.34, 0.2], [-0.8, 0.34, 0.2], [-0.5, -0.34, 0.2], [-0.2, 0.34, 0.2], [0.1, -0.34, 0.2], [0.4, 0.34, 0.2], [0.7, -0.34, 0.2], [1.0, 0.34, 0.2], [1.3, -0.34, 0.2], [1.7, 0, 0.2]], shader: "glow", color: "#f472b6" },
    { id: "stalk", group: "atp-synthase", label: "ATP synthase", type: "cylinder", size: [0.035, 0.035, 0.28], pos: [-1.55, 0.5, 0.2], material: "metal" },
    { id: "knob", group: "atp-synthase", type: "sphere", size: [0.1], pos: [-1.55, 0.68, 0.2], shader: "glow", color: "#fde047" },
    { id: "mtdna", group: "mtdna", label: "mtDNA", type: "torus", size: [0.3, 0.04], pos: [0.9, -0.15, -0.3], rot: [70, 15, 0], shader: "glow", color: "#7dd3fc" },
    { id: "atp-1", group: "atp", label: "ATP", type: "sphere", size: [0.075], shader: "glow", color: "#fde047", anim: { type: "travel", from: [-1.2, 0.95, 0.2], to: [-0.4, 1.6, 0.5], speed: 0.33, phase: 0 } },
    { id: "atp-2", group: "atp", type: "sphere", size: [0.075], shader: "glow", color: "#fde047", anim: { type: "travel", from: [0.2, 0.95, 0.2], to: [1.0, 1.6, 0.5], speed: 0.33, phase: 0.35 } },
    { id: "atp-3", group: "atp", type: "sphere", size: [0.075], shader: "glow", color: "#fde047", anim: { type: "travel", from: [1.4, 0.95, 0.2], to: [2.3, 1.5, 0.5], speed: 0.33, phase: 0.7 } },
  ],
  ops: [
    { op: "array", of: "crista", count: 3, offset: [0, 0, -0.42] },
    { op: "array", of: "stalk", count: 7, offset: [0.52, 0, 0] },
    { op: "array", of: "knob", count: 7, offset: [0.52, 0, 0] },
  ],
});

RECIPES.neuron = () => ({
  floor: false,
  view: "front",
  always: true,
  labels: "callout",
  height: 420,
  parts: [
    { id: "soma", group: "soma", label: "Soma (cell body)", type: "sphere", size: [0.6], pos: [-3, 0, 0], noise: { amp: 0.06, freq: 2.4, seed: 4 }, color: "#a78bfa" },
    { id: "dendrite", group: "dendrites", label: "Dendrites", type: "tube", size: [0.06], points: [[-3.35, 0.2, 0], [-3.9, 0.75, 0.1], [-4.5, 1.0, 0.45]], color: "#c4b5fd" },
    { id: "branch", group: "dendrites", type: "tube", size: [0.04], points: [[-3.9, 0.75, 0.1], [-4.3, 0.4, 0.7], [-4.8, 0.45, 1.0]], color: "#c4b5fd" },
    { id: "axon", group: "axon", label: "Axon", type: "tube", size: [0.085], points: [[-2.45, 0, 0], [-0.8, 0, 0], [1.2, 0, 0], [3.4, 0, 0], [4.3, 0, 0]], color: "#93c5fd" },
    { id: "myelin", group: "myelin", label: "Myelin sheath", type: "capsule", size: [0.2, 0.55], pos: [-1.5, 0, 0], rot: [0, 0, 90], color: "#fbbf24" },
    { id: "terminal", group: "terminals", label: "Axon terminals", type: "sphere", size: [0.17], pos: [4.55, 0, 0], shader: "glow", color: "#34d399" },
    { id: "spike", group: "signal", label: "Action potential", type: "sphere", size: [0.17], shader: "glow", color: "#fef08a", anim: { type: "travel", from: [-2.4, 0, 0], to: [4.3, 0, 0], speed: 0.28, phase: 0 } },
  ],
  ops: [
    { op: "radial", of: "dendrite", count: 7, axis: "x", center: [-3, 0, 0] },
    { op: "radial", of: "branch", count: 7, axis: "x", center: [-3, 0, 0] },
    { op: "array", of: "myelin", count: 6, offset: [0.95, 0, 0] },
    { op: "ring", of: "terminal", count: 5, radius: 0.34, axis: "x", faceOut: false },
  ],
});

RECIPES.brain = () => ({
  floor: false,
  view: "iso",
  always: false,
  labels: "callout",
  height: 440,
  parts: [
    { id: "hemisphere", group: "hemispheres", label: "Cerebrum (two hemispheres)", type: "sphere", size: [1], scale: [0.6, 0.78, 1.3], pos: [0.66, 0.1, 0], noise: { amp: 0.085, freq: 3.4, seed: 7, ridge: true }, color: "#eeA0b8" },
    { id: "cerebellum", group: "cerebellum", label: "Cerebellum", type: "sphere", size: [0.5], scale: [1.25, 0.7, 0.9], pos: [0, -0.62, -1.0], noise: { amp: 0.05, freq: 6, seed: 3, ridge: true }, color: "#c77d9c" },
    { id: "brainstem", group: "brainstem", label: "Brainstem", type: "capsule", size: [0.17, 0.8], pos: [0, -0.95, -0.45], rot: [25, 0, 0], color: "#e9b9a6" },
    { id: "frontal", group: "frontal", label: "Frontal lobe: planning, decisions", type: "sphere", size: [0.12], pos: [0, 0.5, 1.5], shader: "glow", color: "#fb7185" },
    { id: "parietal", group: "parietal", label: "Parietal lobe: touch, space", type: "sphere", size: [0.12], pos: [0, 1.0, -0.15], shader: "glow", color: "#60a5fa" },
    { id: "occipital", group: "occipital", label: "Occipital lobe: vision", type: "sphere", size: [0.12], pos: [0, 0.5, -1.55], shader: "glow", color: "#34d399" },
    { id: "temporal", group: "temporal", label: "Temporal lobe: hearing, memory", type: "sphere", size: [0.12], pos: [1.12, -0.3, 0.3], shader: "glow", color: "#fbbf24" },
  ],
  ops: [
    { op: "radial", of: "hemisphere", count: 2, axis: "y" },
    { op: "radial", of: "temporal", count: 2, axis: "y" },
  ],
});

// The heart is ONE organ: its four chambers are slices of a single smooth muscle (signed-distance chambers blended into one surface, then
// partitioned along the atrioventricular and interventricular grooves), so the seams read as grooves and each chamber stays its own part:
// separately coloured, labelled, pickable and exploded. It is built in a "heart frame" (long axis up, origin on the atrioventricular groove)
// and turned as a whole: apex down, to the viewer's right and toward the viewer. Chambers scale about that groove, so a beat squeezes them
// toward the valves without opening gaps. Vessel and coronary centrelines are baked: they were projected onto the chamber surface (the
// coronaries lie IN the grooves), which is too costly to recompute on every request.
const HEART_FRAME: V = [-14, 8, 30];
const HEART_PATHS: Record<string, V[]> = {
  aorta: [[-0.085, 0.099, 0.05], [-0.185, 0.549, 0.11], [-0.205, 1.049, 0.05], [-0.065, 1.419, -0.15], [0.235, 1.519, -0.43], [0.515, 1.279, -0.73], [0.575, 0.699, -0.9], [0.555, -0.201, -0.97], [0.515, -0.651, -0.97]],
  brachiocephalic: [[-0.085, 1.499, -0.13], [-0.165, 1.719, -0.11], [-0.245, 1.919, -0.09]],
  carotid: [[0.07, 1.544, -0.276], [0.09, 1.764, -0.256], [0.11, 1.944, -0.256]],
  subclavian: [[0.195, 1.579, -0.39], [0.315, 1.799, -0.43], [0.415, 1.979, -0.45]],
  pulmonaryTrunk: [[0.04, 0.2, 0.361], [-0.067, 0.501, 0.301], [-0.007, 0.821, 0.221], [0.033, 0.961, -0.199]],
  lpa: [[0.033, 0.961, -0.199], [0.333, 0.981, -0.279], [0.633, 0.901, -0.339], [0.853, 0.801, -0.379]],
  rpa: [[0.033, 0.961, -0.199], [-0.327, 0.941, -0.399], [-0.767, 0.881, -0.499], [-1.087, 0.801, -0.499]],
  svc: [[-0.86, 0.218, 0.091], [-0.88, 0.618, 0.051], [-0.86, 1.018, 0.031], [-0.84, 1.318, 0.031]],
  ivc: [[-0.636, -0.326, 0.111], [-0.656, -0.626, 0.051], [-0.636, -0.876, 0.031]],
  lspv: [[0.295, 0.491, -0.602], [0.574, 0.651, -0.722], [0.915, 0.811, -0.822]],
  lipv: [[0.344, 0.357, -0.597], [0.614, 0.297, -0.717], [0.944, 0.237, -0.817]],
  rspv: [[-0.455, 0.091, -0.54], [-0.734, 0.241, -0.66], [-1.075, 0.391, -0.76]],
  ripv: [[-0.361, -0.042, -0.541], [-0.631, -0.102, -0.661], [-0.961, -0.162, -0.761]],
  lad: [[0.064, 0.117, 0.025], [0.384, 0.053, 0.362], [0.574, -0.172, 0.461], [0.683, -0.451, 0.548], [0.721, -0.783, 0.555], [1.024, -1.469, 0.316]],
  rca: [[-0.212, -0.035, 0.596], [-0.408, -0.165, 0.541], [-0.622, -0.323, 0.431], [-0.718, -0.421, 0.171], [-0.574, -0.383, -0.101], [-0.141, -0.098, -0.055], [-0.141, -0.105, -0.093], [-0.139, -0.134, -0.25], [-0.016, -0.113, -0.486]],
  lcx: [[0.241, 0.155, 0.179], [0.357, 0.202, 0.04], [0.452, 0.22, -0.187], [0.397, 0.148, -0.417], [0.231, 0.02, -0.552], [0.016, -0.099, -0.508], [-0.128, -0.138, -0.296], [-0.14, -0.109, -0.108]],
  blue: [[-0.84, 1.318, 0.031], [-0.86, 1.018, 0.031], [-0.88, 0.618, 0.051], [-0.86, 0.218, 0.091], [-0.649, 0.008, 0.196], [-0.042, -0.365, 0.409], [0.248, -0.771, 0.468], [0.171, -0.288, 0.484], [0.043, 0.205, 0.38], [-0.067, 0.501, 0.301], [-0.007, 0.821, 0.221], [0.033, 0.961, -0.199], [0.333, 0.981, -0.279], [0.633, 0.901, -0.339], [0.853, 0.801, -0.379]],
  red: [[0.915, 0.811, -0.822], [0.595, 0.611, -0.722], [0.295, 0.491, -0.602], [-0.033, 0.253, -0.475], [0.373, -0.33, -0.128], [0.666, -0.886, 0.072], [0.386, -0.464, 0.081], [0.041, -0.08, 0.077], [-0.085, 0.099, 0.05], [-0.185, 0.549, 0.11], [-0.205, 1.049, 0.05], [-0.065, 1.419, -0.15], [0.235, 1.519, -0.43], [0.515, 1.279, -0.73], [0.575, 0.699, -0.9], [0.555, -0.201, -0.97]],
};
function heartChambers(): Record<"lv" | "rv" | "la" | "ra", Record<string, unknown>> {
  const T = (by: V, of: object) => ({ mod: "translate", by, of });
  const ell = (c: V, radii: V, rot?: V) => T(c, rot ? { mod: "rotate", deg: rot, of: { prim: "ellipsoid", radii } } : { prim: "ellipsoid", radii });
  const seg = (a: V, b: V, r1: number, r2: number) => ({ prim: "segment", a, b, r1, r2 });
  const off = (r: number, of: object) => ({ mod: "offset", r, of });
  const LVe = ell([0.2, -0.72, -0.14], [0.64, 0.82, 0.62]);
  const LVa = seg([0.2, -0.8, -0.12], [0.1, -1.66, 0.04], 0.5, 0.15); // tapers to the apex
  const RVe = ell([-0.3, -0.62, 0.28], [0.56, 0.7, 0.44], [0, 0, -14]);
  const conus = seg([-0.1, -0.32, 0.42], [0.1, 0.46, 0.4], 0.28, 0.2); // right ventricular outflow, up to the pulmonary valve
  const RA = ell([-0.56, 0.3, 0.04], [0.4, 0.48, 0.42], [0, 0, 8]);
  const RAu = ell([-0.26, 0.5, 0.4], [0.28, 0.12, 0.18], [0, 25, -8]); // right auricle, over the aortic root
  const LA = ell([0.18, 0.36, -0.42], [0.56, 0.34, 0.4]);
  const LAu = ell([0.62, 0.36, 0.14], [0.24, 0.11, 0.16], [0, -30, 18]); // left auricle, beside the pulmonary trunk
  const body = { op: "smooth-union", k: 0.16, of: [LVe, LVa, RVe, conus, RA, RAu, LA, LAu] };
  const below = { prim: "plane", n: [0, 1, 0], d: 0 }, above = { prim: "plane", n: [0, -1, 0], d: 0 };
  const conusR = off(0.05, conus), rvReg = { op: "union", of: [off(0.07, RVe), conusR] }, raReg = { op: "union", of: [off(0.06, RA), off(0.05, RAu)] };
  const atria = { op: "subtract", of: [above, conusR] }, k = 0.035;
  return {
    lv: { op: "smooth-subtract", k, of: [{ op: "smooth-intersect", k, of: [body, below] }, rvReg] },
    rv: { op: "smooth-intersect", k, of: [body, { op: "union", of: [below, conusR] }, rvReg] },
    ra: { op: "smooth-intersect", k, of: [body, atria, raReg] },
    la: { op: "smooth-subtract", k, of: [{ op: "smooth-intersect", k, of: [body, atria] }, raReg] },
  };
}
RECIPES.heart = () => {
  const P = HEART_PATHS, C = heartChambers();
  const parts: Array<Record<string, unknown>> = [];
  // Systole: the atria squeeze first, the ventricles a sixth of a beat later (about 69 beats a minute).
  const chamber = (id: string, group: string, label: string | null, color: string, sdf: object, phase: number) =>
    parts.push({ id, group, ...(label ? { label } : {}), type: "sdf", sdf, res: 60, smooth: 2, extent: 2.3, rot: HEART_FRAME, color, material: "myocardium", seeThrough: false, anim: { type: "beat", speed: 1.15, amp: 0.05, phase } });
  chamber("lv", "left-ventricle", "Left ventricle", "#7a1020", C.lv, 0.16);
  chamber("rv", "right-ventricle", "Right ventricle", "#8f1f30", C.rv, 0.16);
  chamber("la", "atria", "Atria", "#9a2a36", C.la, 0);
  chamber("ra", "atria", null, "#6a1f3c", C.ra, 0);
  const tube = (id: string, group: string, label: string | null, r: number, points: V[], color: string, material = "vessel") =>
    parts.push({ id, group, ...(label ? { label } : {}), type: "tube", size: [r], points, color, material, seeThrough: false });
  const ART = "#b8141f", PA = "#2c4bb4", VEIN = "#243a8c", PV = "#a8222e", COR = "#ff5040";
  tube("aorta", "aorta", "Aorta", 0.19, P.aorta!, ART);
  tube("brachiocephalic", "aorta", null, 0.085, P.brachiocephalic!, ART);
  tube("carotid", "aorta", null, 0.07, P.carotid!, ART);
  tube("subclavian", "aorta", null, 0.072, P.subclavian!, ART);
  tube("pulmonary-trunk", "pulmonary", "Pulmonary artery", 0.18, P.pulmonaryTrunk!, PA);
  tube("lpa", "pulmonary", null, 0.12, P.lpa!, PA);
  tube("rpa", "pulmonary", null, 0.12, P.rpa!, PA);
  tube("svc", "venae-cavae", "Vena cava", 0.15, P.svc!, VEIN);
  tube("ivc", "venae-cavae", null, 0.16, P.ivc!, VEIN);
  tube("lspv", "pulmonary-veins", "Pulmonary veins", 0.075, P.lspv!, PV);
  tube("lipv", "pulmonary-veins", null, 0.072, P.lipv!, PV);
  tube("rspv", "pulmonary-veins", null, 0.075, P.rspv!, PV);
  tube("ripv", "pulmonary-veins", null, 0.072, P.ripv!, PV);
  tube("lad", "coronary", "Coronary arteries", 0.034, P.lad!, COR, "coronary");
  tube("rca", "coronary", null, 0.034, P.rca!, COR, "coronary");
  tube("lcx", "coronary", null, 0.03, P.lcx!, COR, "coronary");
  // Blood: glowing orbs that travel the real circuit and show THROUGH the muscle. Blue: venae cavae, right atrium, right ventricle,
  // pulmonary trunk, to the lungs. Orange-red: from the lungs, left atrium, left ventricle, out through the aorta.
  parts.push({ id: "blood-blue", group: "blood", label: "Blood flow", type: "stream", size: [0.075, 14], points: P.blue!, shader: "flow", color: "#3d9bff", anim: { type: "travel", speed: 0.16 } });
  parts.push({ id: "blood-red", group: "blood", type: "stream", size: [0.075, 14], points: P.red!, shader: "flow", color: "#ff7a3d", anim: { type: "travel", speed: 0.16, phase: 0.03 } });
  return {
    floor: false,
    view: "front",
    always: true,
    labels: "callout",
    height: 460,
    materials: {
      myocardium: { color: "#6e1220", roughness: 0.48, clearcoat: 0.4, clearcoatRoughness: 0.32 },
      vessel: { color: "#cc3333", roughness: 0.34, clearcoat: 0.6, clearcoatRoughness: 0.22 },
      coronary: { color: "#ff5040", roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2 },
    },
    parts,
    ops: [],
  };
};

// A bicycle built ONLY from attachment rules: no Euler angle and no hand-computed length anywhere. Tubes are spans between joints, wheels are tori
// whose axle points along z, spokes are children of their wheel (copied around it by a radial op in the wheel's own frame), and the cranks and
// pedals are children of the spinning bottom bracket, so everything that should turn together does.
RECIPES.bicycle = () => {
  const RA: V = [-0.52, 0.36, 0], FA: V = [0.52, 0.36, 0], BB: V = [-0.04, 0.3, 0], ST: V = [-0.17, 0.86, 0], HT: V = [0.37, 0.84, 0], HB: V = [0.41, 0.67, 0];
  const tube = (id: string, a: unknown, b: unknown, r: number, extra: Record<string, unknown> = {}) => ({ id, group: "frame", type: "cylinder", size: [r, r], span: [a, b], color: "#4c8dff", material: "metal", ...extra });
  const wheel = (side: string, at: V) => [
    { id: `${side}-wheel`, group: "wheels", label: side === "rear" ? "Wheels" : undefined, type: "torus", size: [0.34, 0.028], pos: at, axis: "z", material: "rubber", anim: { type: "spin", axis: "self", speed: -3 } },
    { id: `${side}-rim`, parent: `${side}-wheel`, group: "wheels", type: "torus", size: [0.31, 0.012], axis: "z", material: "steel" },
    { id: `${side}-hub`, parent: `${side}-wheel`, group: "wheels", type: "cylinder", size: [0.035, 0.035, 0.1], axis: "z", material: "steel" },
    { id: `${side}-spoke`, parent: `${side}-wheel`, group: "spokes", label: side === "rear" ? "Spokes" : undefined, type: "cylinder", size: [0.004, 0.004], span: [`@${side}-hub.center`, { at: `${side}-hub.center`, offset: [0, 0.3, 0] }], material: "steel" },
  ];
  return {
    view: "iso", always: true, labels: "callout", height: 420,
    parts: [
      ...wheel("rear", RA), ...wheel("front", FA),
      tube("seat-tube", BB, ST, 0.022, { label: "Frame" }),
      tube("top-tube", ST, HT, 0.02),
      tube("down-tube", BB, HB, 0.025),
      tube("head-tube", HB, HT, 0.028),
      tube("chainstay", BB, RA, 0.012, { pos: undefined }),
      tube("seatstay", ST, RA, 0.011),
      tube("fork", HB, FA, 0.016, { group: "fork", label: "Fork" }),
      { id: "seatpost", group: "seat", type: "cylinder", size: [0.014, 0.014], span: ["@seat-tube.end", { at: "seat-tube.end", offset: [-0.04, 0.12, 0] }], material: "steel" },
      { id: "saddle", group: "seat", label: "Saddle", type: "capsule", size: [0.045, 0.16], at: { at: "seatpost.end", offset: [0, 0.03, 0] }, axis: "x", color: "#1f2937" },
      { id: "stem", group: "bars", type: "cylinder", size: [0.016, 0.016], span: ["@head-tube.end", { at: "head-tube.end", offset: [0.05, 0.12, 0] }], material: "steel" },
      { id: "handlebar", group: "bars", label: "Handlebar", type: "capsule", size: [0.016, 0.44], at: "@stem.end", axis: "z", color: "#1f2937" },
      { id: "bottom-bracket", group: "drive", type: "cylinder", size: [0.035, 0.035, 0.09], pos: BB, axis: "z", material: "steel", anim: { type: "spin", axis: "self", speed: -1.4 } },
      { id: "chainring", parent: "bottom-bracket", group: "drive", label: "Chainring", type: "torus", size: [0.1, 0.01], at: { at: "bottom-bracket.center", offset: [0, 0, 0.05] }, axis: "z", material: "steel" },
      { id: "crank", parent: "bottom-bracket", group: "drive", label: "Cranks and pedals", type: "box", size: [0.03, 0.02, 0.015], span: [{ at: "bottom-bracket.center", offset: [0, 0, 0.07] }, { at: "bottom-bracket.center", offset: [0, -0.17, 0.07] }] },
      { id: "pedal", parent: "crank", group: "drive", type: "box", size: [0.1, 0.02, 0.06], at: { at: "crank.end", offset: [0, 0, 0.04] }, color: "#1f2937" },
      // the other side: a crank on the same axle pointing the opposite way (180 degrees apart), with its own pedal
      { id: "crank-l", parent: "bottom-bracket", group: "drive", type: "box", size: [0.03, 0.02, 0.015], span: [{ at: "bottom-bracket.center", offset: [0, 0, -0.07] }, { at: "bottom-bracket.center", offset: [0, 0.17, -0.07] }] },
      { id: "pedal-l", parent: "crank-l", group: "drive", type: "box", size: [0.1, 0.02, 0.06], at: { at: "crank-l.end", offset: [0, 0, -0.04] }, color: "#1f2937" },
    ],
    ops: [
      { op: "radial", of: "rear-spoke", count: 12, axis: "z" },
      { op: "radial", of: "front-spoke", count: 12, axis: "z" },
    ],
  };
};

// A person (1.75 m, facing +z, standing on y = 0), made with spans so every limb meets its joint. params { walk: true } swings the legs and arms
// about the hips and shoulders (hinges), feet and hands follow as children; { color } sets the shirt.
RECIPES.person = (p) => {
  const walk = p && (p as { walk?: unknown }).walk === true, shirt = typeof (p as { color?: unknown })?.color === "string" ? String((p as { color: string }).color) : "#6a9bcc";
  const swing = (phase: number, amp: number, pivot: string) => (walk ? { anim: { type: "swing", axis: "x", amp, speed: 4, phase, pivot } } : {});
  const limb = (id: string, a: unknown, b: unknown, r: number, extra: Record<string, unknown>) => ({ id, type: "capsule", size: [r], span: [a, b], ...extra });
  return {
    view: "front", always: walk, labels: "callout", height: 420,
    parts: [
      { id: "torso", group: "body", label: "Torso", type: "capsule", size: [0.17, 0.32], pos: [0, 1.22, 0], color: shirt, material: "plastic-matte" },
      { id: "hips", group: "body", type: "capsule", size: [0.15, 0.16], pos: [0, 0.95, 0], axis: "x", color: "#374151" },
      { id: "neck", group: "head", type: "cylinder", size: [0.05, 0.05], span: ["@torso.end", { at: "torso.end", offset: [0, 0.08, 0] }], color: "#e8b996" },
      { id: "head", group: "head", label: "Head", type: "sphere", size: [0.12], pos: { at: "neck.end", offset: [0, 0.1, 0] }, scale: [0.9, 1.08, 0.95], color: "#e8b996" },
      { id: "hair", parent: "head", group: "head", type: "sphere", size: [0.125], pos: { at: "head.center", offset: [0, 0.035, -0.012] }, scale: [0.92, 0.85, 0.95], color: "#3b2f2a" },
      limb("arm-l", [-0.24, 1.42, 0], [-0.3, 0.86, 0], 0.05, { group: "arms", label: "Arms", color: shirt, ...swing(Math.PI, 30, "@arm-l.start") }),
      limb("arm-r", [0.24, 1.42, 0], [0.3, 0.86, 0], 0.05, { group: "arms", color: shirt, ...swing(0, 30, "@arm-r.start") }),
      { id: "hand-l", parent: "arm-l", group: "arms", type: "sphere", size: [0.055], pos: "@arm-l.end", color: "#e8b996" },
      { id: "hand-r", parent: "arm-r", group: "arms", type: "sphere", size: [0.055], pos: "@arm-r.end", color: "#e8b996" },
      limb("leg-l", [-0.1, 0.92, 0], [-0.11, 0.08, 0], 0.07, { group: "legs", label: "Legs", color: "#374151", ...swing(0, 28, "@leg-l.start") }),
      limb("leg-r", [0.1, 0.92, 0], [0.11, 0.08, 0], 0.07, { group: "legs", color: "#374151", ...swing(Math.PI, 28, "@leg-r.start") }),
      { id: "foot-l", parent: "leg-l", group: "legs", type: "box", size: [0.1, 0.06, 0.24], pos: { at: "leg-l.end", offset: [0, -0.03, 0.05] }, bevel: 0.5, color: "#1f2937" },
      { id: "foot-r", parent: "leg-r", group: "legs", type: "box", size: [0.1, 0.06, 0.24], pos: { at: "leg-r.end", offset: [0, -0.03, 0.05] }, bevel: 0.5, color: "#1f2937" },
    ],
    ops: [],
  };
};

// ---------------------------------------------------------------- everyday objects (proportioned in metres, y up)

// A car built the way the method teaches (and the pattern the modeler is shown for cars): ONE lofted body from tail to nose, a lofted
// glass greenhouse and roof on it, wheels with hubs on their axles (spinning about their own axle), lights, grille and mirrors, everything
// parented to the body, one side built and mirrored. World space: forward +x, up +y, width z.
RECIPES.car = () => ({
  space: "world", view: "iso", always: true, labels: "callout", height: 400,
  parts: [
    { id: "chassis", group: "body", label: "Body", type: "loft", color: "#e11d48", material: "metal",
      stations: [[-2.2, 1.62, 0.52, 0.62, 0.75], [-1.95, 1.84, 0.7, 0.67, 0.85], [0, 1.86, 0.7, 0.66, 0.85], [1.55, 1.8, 0.6, 0.62, 0.8], [2.05, 1.66, 0.44, 0.56, 0.7], [2.26, 1.3, 0.24, 0.5, 0.55]] },
    { id: "glass", group: "windows", label: "Windows", parent: "chassis", type: "loft", material: "glass", color: "#1f2a36",
      stations: [[-1.45, 1.52, 0.06, 1.02, 0.7], [-1.05, 1.56, 0.5, 1.26, 0.78], [0.45, 1.52, 0.5, 1.26, 0.78], [1.05, 1.46, 0.06, 1.02, 0.6]] },
    { id: "cabin", group: "cabin", label: "Cabin", parent: "chassis", type: "loft", color: "#e11d48", material: "metal", stations: [[-1.0, 1.42, 0.07, 1.52, 0.9], [0.4, 1.4, 0.07, 1.52, 0.9]] },
    { id: "grille", group: "body", parent: "chassis", type: "box", size: [0.05, 0.16, 0.95], pos: [2.24, 0.5, 0], material: "dark" },
    { id: "bumper-r", group: "bumpers", label: "Bumpers", parent: "chassis", type: "box", size: [0.16, 0.18, 1.6], pos: [-2.2, 0.42, 0], bevel: 0.5, material: "dark" },
    { id: "headlight", group: "lights", label: "Lights", parent: "chassis", type: "sphere", size: [0.12], scale: [0.45, 0.8, 1.6], pos: [2.12, 0.7, 0.62], shader: "glow", color: "#fff6c8" },
    { id: "taillight", group: "lights", parent: "chassis", type: "box", size: [0.05, 0.12, 0.38], pos: [-2.2, 0.76, 0.6], shader: "glow", color: "#ff3b3b" },
    { id: "mirror", group: "body", parent: "chassis", type: "box", size: [0.12, 0.1, 0.16], pos: [0.62, 1.08, 0.98], bevel: 0.4, color: "#e11d48", material: "metal" },
    { id: "wheel", group: "wheels", label: "Wheels", parent: "chassis", type: "cylinder", size: [0.36, 0.36, 0.26], axis: "z", pos: [1.35, 0.36, 0.86], material: "rubber", anim: { type: "spin", axis: "self", speed: -8 } },
    { id: "hub", group: "wheels", parent: "wheel", type: "cylinder", size: [0.2, 0.2, 0.28], axis: "z", pos: [1.35, 0.36, 0.86], material: "chrome" },
  ],
  ops: [
    { op: "mirror", of: "wheels", axis: "z" },
    { op: "mirror", of: "wheels", axis: "x" },
    { op: "mirror", of: "headlight", axis: "z" },
    { op: "mirror", of: "taillight", axis: "z" },
    { op: "mirror", of: "mirror", axis: "z" },
  ],
});

RECIPES.house = () => ({
  view: "iso", always: false, labels: "callout", height: 400,
  parts: [
    { id: "walls", group: "walls", label: "Walls", type: "box", size: [4.2, 2.4, 3.2], pos: [0, 1.2, 0], bevel: 0.05, color: "#f1e6d2", material: "plastic-matte" },
    { id: "roof", group: "roof", label: "Roof", type: "extrude", points: [[-2.5, 0], [2.5, 0], [0, 1.7]], depth: 3.7, pos: [0, 2.4, 0], color: "#b45a3c", material: "plastic-matte" },
    { id: "door", group: "door", label: "Door", type: "box", size: [0.85, 1.55, 0.1], pos: [0, 0.78, 1.62], bevel: 0.2, material: "wood" },
    { id: "knob", group: "door", type: "sphere", size: [0.06], pos: [0.28, 0.8, 1.7], material: "gold" },
    { id: "step", group: "door", type: "box", size: [1.3, 0.12, 0.5], pos: [0, 0.06, 1.85], material: "aluminium" },
    { id: "window", group: "windows", label: "Windows", type: "box", size: [0.9, 0.9, 0.1], pos: [1.3, 1.45, 1.62], bevel: 0.2, material: "glass" },
    { id: "frame", group: "windows", type: "box", size: [1.0, 0.07, 0.12], pos: [1.3, 1.45, 1.63], material: "white" },
    { id: "chimney", group: "chimney", label: "Chimney", type: "box", size: [0.5, 1.2, 0.5], pos: [1.4, 3.35, -0.5], color: "#8a4b3a", material: "plastic-matte" },
    { id: "smoke", group: "chimney", type: "sphere", size: [0.18], pos: [1.4, 4.2, -0.5], material: "white", anim: { type: "bob", amp: 0.25, speed: 1.2 } },
  ],
  ops: [{ op: "mirror", of: "window", axis: "x" }, { op: "mirror", of: "frame", axis: "x" }],
});

RECIPES.tree = (p) => {
  const pine = p.kind !== "oak";
  return {
    view: "front", always: true, labels: "callout", height: 400,
    parts: [
      { id: "trunk", group: "trunk", label: "Trunk", type: "cylinder", size: [0.2, 0.32, 2.2], pos: [0, 1.1, 0], material: "wood", noise: { amp: 0.03, freq: 3, seed: 2 } },
      ...(pine
        ? [
            { id: "tier-1", group: "foliage", label: "Needles", type: "cone", size: [1.5, 1.6], pos: [0, 2.6, 0], color: "#1f7a4a", material: "plastic-matte", noise: { amp: 0.05, freq: 2.5, seed: 4 } },
            { id: "tier-2", group: "foliage", type: "cone", size: [1.15, 1.4], pos: [0, 3.5, 0], color: "#27935a", material: "plastic-matte", noise: { amp: 0.05, freq: 2.5, seed: 5 } },
            { id: "tier-3", group: "foliage", type: "cone", size: [0.8, 1.2], pos: [0, 4.3, 0], color: "#31a96a", material: "plastic-matte", noise: { amp: 0.05, freq: 2.5, seed: 6 } },
          ]
        : [
            { id: "crown", group: "foliage", label: "Crown", type: "sphere", size: [1.7], pos: [0, 3.5, 0], color: "#3f9b4a", material: "plastic-matte", noise: { amp: 0.28, freq: 1.6, seed: 8 } },
            { id: "crown-2", group: "foliage", type: "sphere", size: [1.1], pos: [0.9, 3.2, 0.5], color: "#4cb35a", material: "plastic-matte", noise: { amp: 0.2, freq: 1.8, seed: 9 } },
            { id: "root", group: "roots", label: "Roots", type: "cone", size: [0.5, 0.5], pos: [0, 0.08, 0], rot: [180, 0, 0], material: "wood" },
          ]),
    ],
    ops: pine ? [] : [{ op: "radial", of: "root", count: 5, axis: "y", center: [0, 0, 0], start: 0 }],
  };
};

RECIPES.chair = () => ({
  view: "iso", always: false, labels: "callout", height: 380,
  parts: [
    { id: "seat", group: "seat", label: "Seat", type: "box", size: [1.15, 0.14, 1.1], pos: [0, 0.95, 0], bevel: 0.4, material: "wood" },
    { id: "cushion", group: "seat", type: "box", size: [1.0, 0.1, 0.95], pos: [0, 1.06, 0], bevel: 0.8, color: "#4c8dff", material: "rubber" },
    { id: "leg", group: "legs", label: "Legs", type: "cylinder", size: [0.06, 0.05, 0.95], pos: [0.48, 0.47, 0.45], material: "wood" },
    { id: "back-post", group: "back", label: "Backrest", type: "cylinder", size: [0.05, 0.05, 1.15], pos: [0.5, 1.55, -0.47], material: "wood" },
    { id: "rail", group: "back", type: "box", size: [1.05, 0.14, 0.07], pos: [0, 1.95, -0.47], bevel: 0.4, material: "wood" },
    { id: "slat", group: "back", type: "box", size: [0.9, 0.09, 0.05], pos: [0, 1.62, -0.47], bevel: 0.4, material: "wood" },
  ],
  ops: [
    { op: "mirror", of: "leg", axis: "x" },
    { op: "mirror", of: "legs", axis: "z" },
    { op: "mirror", of: "back-post", axis: "x" },
    { op: "array", of: "slat", count: 3, offset: [0, -0.28, 0] },
  ],
});

RECIPES.robot = () => ({
  view: "front", always: true, labels: "callout", height: 420,
  parts: [
    { id: "torso", group: "torso", label: "Torso", type: "box", size: [1.3, 1.5, 0.85], pos: [0, 2.15, 0], bevel: 0.3, material: "plastic", color: "#dfe6f5" },
    { id: "core", group: "torso", type: "sphere", size: [0.18], pos: [0, 2.25, 0.46], shader: "glow", color: "#38bdf8" },
    { id: "neck", group: "head", type: "cylinder", size: [0.16, 0.16, 0.2], pos: [0, 3.0, 0], material: "steel" },
    { id: "head", group: "head", label: "Head", type: "box", size: [0.95, 0.75, 0.8], pos: [0, 3.5, 0], bevel: 0.35, material: "plastic", color: "#dfe6f5" },
    { id: "visor", group: "head", type: "box", size: [0.78, 0.26, 0.05], pos: [0, 3.5, 0.41], bevel: 0.5, material: "dark" },
    { id: "eye", group: "eyes", label: "Eyes", type: "sphere", size: [0.08], pos: [0.2, 3.5, 0.45], shader: "glow", color: "#7dd3fc" },
    { id: "antenna", group: "antenna", label: "Antenna", type: "cylinder", size: [0.03, 0.03, 0.4], pos: [0, 4.05, 0], material: "steel" },
    { id: "bulb", group: "antenna", type: "sphere", size: [0.09], pos: [0, 4.3, 0], shader: "glow", color: "#f87171", anim: { type: "pulse", amp: 0.25, speed: 5 } },
    { id: "shoulder", group: "arms", label: "Arms", type: "sphere", size: [0.26], pos: [0.9, 2.7, 0], material: "steel" },
    { id: "arm", group: "arms", type: "capsule", size: [0.17, 0.95], pos: [0.9, 2.0, 0], material: "plastic", color: "#c9d3e8" },
    { id: "hand", group: "arms", type: "sphere", size: [0.2], pos: [0.9, 1.25, 0], material: "dark" },
    { id: "hip", group: "legs", type: "sphere", size: [0.24], pos: [0.38, 1.35, 0], material: "steel" },
    { id: "leg", group: "legs", label: "Legs", type: "capsule", size: [0.19, 0.8], pos: [0.38, 0.8, 0], material: "plastic", color: "#c9d3e8" },
    { id: "foot", group: "legs", type: "box", size: [0.45, 0.2, 0.7], pos: [0.38, 0.1, 0.1], bevel: 0.5, material: "dark" },
  ],
  ops: [
    { op: "mirror", of: "eye", axis: "x" },
    { op: "mirror", of: "arms", axis: "x" },
    { op: "mirror", of: "legs", axis: "x" },
  ],
});

RECIPES.airplane = () => ({
  floor: false,
  view: "iso", always: true, labels: "callout", height: 400,
  parts: [
    { id: "fuselage", group: "fuselage", label: "Fuselage", type: "capsule", size: [0.5, 4.4], pos: [0, 1, 0], rot: [0, 0, 90], material: "plastic", color: "#f4f6fb" },
    { id: "nose", group: "fuselage", type: "sphere", size: [0.5], pos: [2.7, 1, 0], scale: [1.3, 1, 1], material: "plastic", color: "#f4f6fb" },
    { id: "cockpit", group: "cockpit", label: "Cockpit", type: "sphere", size: [0.32], pos: [2.35, 1.25, 0], scale: [1.4, 0.7, 0.9], material: "glass" },
    { id: "stripe", group: "fuselage", type: "cylinder", size: [0.505, 0.505, 3.6], pos: [-0.2, 1, 0], rot: [0, 0, 90], color: "#2563eb", material: "plastic" },
    { id: "wing", group: "wings", label: "Wings", type: "box", size: [1.5, 0.08, 3.4], pos: [0.2, 0.85, 1.9], rot: [0, 18, 0], bevel: 0.5, material: "plastic", color: "#e5e9f2" },
    { id: "engine", group: "engines", label: "Engines", type: "cylinder", size: [0.28, 0.24, 0.95], pos: [0.7, 0.5, 1.7], rot: [0, 0, 90], material: "steel" },
    { id: "intake", group: "engines", type: "cylinder", size: [0.18, 0.18, 0.05], pos: [1.2, 0.5, 1.7], rot: [0, 0, 90], material: "dark" },
    { id: "stabiliser", group: "tail", label: "Tail", type: "box", size: [0.7, 0.06, 1.5], pos: [-2.1, 1.15, 0.8], rot: [0, 18, 0], bevel: 0.5, material: "plastic", color: "#e5e9f2" },
    { id: "fin", group: "tail", type: "box", size: [0.9, 1.1, 0.07], pos: [-2.0, 1.65, 0], rot: [0, 0, -18], bevel: 0.4, material: "plastic", color: "#2563eb" },
    { id: "window", group: "windows", label: "Windows", type: "sphere", size: [0.07], pos: [1.5, 1.25, 0.48], scale: [1, 1.1, 0.5], material: "glass" },
  ],
  ops: [
    { op: "mirror", of: "wing", axis: "z" },
    { op: "mirror", of: "engine", axis: "z" },
    { op: "mirror", of: "intake", axis: "z" },
    { op: "mirror", of: "stabiliser", axis: "z" },
    { op: "array", of: "window", count: 8, offset: [-0.36, 0, 0] },
    { op: "mirror", of: "window", axis: "z" },
  ],
});

/**
 * A fighter jet, rigged the way an animator would: the airframe is the root; wings, tails, intakes, canopy and nozzles are its children;
 * ailerons, flaps and rudders hang off their own wing or tail on the hinge line; the afterburner flame is a child of its nozzle. Animate
 * the airframe (a path track or rot keys) and everything follows; deflect a control surface and only it moves. Written in world space
 * (nose +x, up +y, span z, about 1 unit = 2.5 m). Params: engines 1|2, wing "delta"|"swept", gear true|false.
 */
RECIPES["fighter-jet"] = (p) => {
  const twin = clampInt(p.engines, 1, 2, 2) === 2;
  const delta = p.wing !== "swept";
  const y = 1.4; // the fuselage axis
  const wingR: number[][] = delta ? [[0.95, 0.38], [-1.15, 2.75], [-1.62, 2.75], [-1.55, 0.38]] : [[0.6, 0.38], [-0.7, 2.6], [-1.15, 2.6], [-1.35, 0.38]];
  const mirrorZ = (pts: number[][]) => pts.map(([a, b]) => [a!, -b!]);
  const wingTipX = delta ? -1.4 : -0.95;
  const parts: Array<Record<string, unknown>> = [
    // the root: a lathe along +x (profile from tail to nose), so the whole aircraft turns about its own centre of mass
    { id: "airframe", group: "fuselage", label: "Fuselage", type: "lathe", rot: [0, 0, -90], pos: [0, y, 0], material: "metal", color: "#8d97a8",
      points: [[0, -3.05], [twin ? 0.42 : 0.3, -3.05], [0.47, -2.5], [0.52, -1.3], [0.54, 0], [0.47, 1.2], [0.36, 2.0], [0.24, 2.6], [0.17, 2.95], [0, 2.95]] },
    { id: "radome", group: "radome", label: "Radome (radar nose)", parent: "airframe", type: "cone", size: [0.17, 0.75], rot: [0, 0, -90], pos: [3.32, y, 0], material: "dark", color: "#4a5263" },
    { id: "canopy", group: "canopy", label: "Cockpit canopy", parent: "airframe", type: "sphere", size: [0.27], scale: [2.6, 1.1, 0.95], pos: [1.75, y + 0.4, 0], material: "glass", color: "#2f5d86" },
    { id: "spine", group: "fuselage", parent: "airframe", type: "capsule", size: [0.16, 2.6], rot: [0, 0, 90], pos: [-0.3, y + 0.4, 0], material: "metal", color: "#8d97a8" },
    // intakes under the wing roots: air goes in here to the engine
    { id: "intake-r", group: "intakes", label: "Air intakes", parent: "airframe", type: "box", size: [1.15, 0.5, 0.34], bevel: 0.3, pos: [0.55, y - 0.18, 0.5], material: "metal", color: "#7d8798" },
    { id: "intake-l", group: "intakes", parent: "airframe", type: "box", size: [1.15, 0.5, 0.34], bevel: 0.3, pos: [0.55, y - 0.18, -0.5], material: "metal", color: "#7d8798" },
    { id: "intake-mouth-r", group: "intakes", parent: "intake-r", type: "box", size: [0.04, 0.4, 0.26], pos: [1.13, y - 0.18, 0.5], material: "dark", color: "#1b1f27" },
    { id: "intake-mouth-l", group: "intakes", parent: "intake-l", type: "box", size: [0.04, 0.4, 0.26], pos: [1.13, y - 0.18, -0.5], material: "dark", color: "#1b1f27" },
    // wings: a flat outline (x along the body, z out along the span) extruded thin; Rx(90) lays the sketch flat
    { id: "wing-r", group: "wings", label: "Wings (make lift)", parent: "airframe", type: "extrude", points: wingR, depth: 0.07, rot: [90, 0, 0], pos: [0, y - 0.05, 0], material: "metal", color: "#98a2b3" },
    { id: "wing-l", group: "wings", parent: "airframe", type: "extrude", points: mirrorZ(wingR), depth: 0.07, rot: [90, 0, 0], pos: [0, y - 0.05, 0], material: "metal", color: "#98a2b3" },
    // control surfaces sit on the trailing edge; each is a child of its wing or tail, hinged at its front edge
    { id: "aileron-r", group: "ailerons", label: "Ailerons (roll)", parent: "wing-r", type: "box", size: [0.3, 0.05, 0.95], pos: [wingTipX - 0.13, y - 0.05, 1.95], pivotAt: { at: "@aileron-r.center", offset: [0.15, 0, 0] }, color: "#d97757" },
    { id: "aileron-l", group: "ailerons", parent: "wing-l", type: "box", size: [0.3, 0.05, 0.95], pos: [wingTipX - 0.13, y - 0.05, -1.95], pivotAt: { at: "@aileron-l.center", offset: [0.15, 0, 0] }, color: "#d97757" },
    { id: "flap-r", group: "flaps", label: "Flaps (slow flight)", parent: "wing-r", type: "box", size: [0.28, 0.05, 0.85], pos: [-1.43, y - 0.05, 0.85], pivotAt: { at: "@flap-r.center", offset: [0.14, 0, 0] }, color: "#c9a227" },
    { id: "flap-l", group: "flaps", parent: "wing-l", type: "box", size: [0.28, 0.05, 0.85], pos: [-1.43, y - 0.05, -0.85], pivotAt: { at: "@flap-l.center", offset: [0.14, 0, 0] }, color: "#c9a227" },
    // all-moving horizontal tails (stabilators): pitch
    { id: "stab-r", group: "stabilators", label: "Stabilators (pitch)", parent: "airframe", type: "extrude", points: [[-2.15, 0.3], [-2.85, 1.35], [-3.2, 1.35], [-3.05, 0.3]], depth: 0.05, rot: [90, 0, 0], pos: [0, y - 0.02, 0], material: "metal", color: "#98a2b3" },
    { id: "stab-l", group: "stabilators", parent: "airframe", type: "extrude", points: [[-2.15, -0.3], [-2.85, -1.35], [-3.2, -1.35], [-3.05, -0.3]], depth: 0.05, rot: [90, 0, 0], pos: [0, y - 0.02, 0], material: "metal", color: "#98a2b3" },
    // vertical tails, canted outwards (twin) or one on the centreline: yaw stability; the rudder is hinged on the trailing edge
    ...(twin
      ? [
        { id: "fin-r", group: "fins", label: "Vertical tails (yaw)", parent: "airframe", type: "extrude", points: [[-1.85, 0], [-2.7, 1.2], [-3.05, 1.2], [-3.0, 0]], depth: 0.05, rot: [18, 0, 0], pos: [0, y + 0.35, 0.36], material: "metal", color: "#98a2b3" },
        { id: "fin-l", group: "fins", parent: "airframe", type: "extrude", points: [[-1.85, 0], [-2.7, 1.2], [-3.05, 1.2], [-3.0, 0]], depth: 0.05, rot: [-18, 0, 0], pos: [0, y + 0.35, -0.36], material: "metal", color: "#98a2b3" },
        { id: "rudder-r", group: "rudders", label: "Rudders (yaw)", parent: "fin-r", type: "box", size: [0.16, 0.6, 0.052], rot: [18, 0, 0], pos: [-2.94, y + 0.35 + 0.45 * Math.cos(18 * Math.PI / 180), 0.36 + 0.45 * Math.sin(18 * Math.PI / 180)], color: "#d97757" },
        { id: "rudder-l", group: "rudders", parent: "fin-l", type: "box", size: [0.16, 0.6, 0.052], rot: [-18, 0, 0], pos: [-2.94, y + 0.35 + 0.45 * Math.cos(18 * Math.PI / 180), -0.36 - 0.45 * Math.sin(18 * Math.PI / 180)], color: "#d97757" },
      ]
      : [
        { id: "fin", group: "fins", label: "Vertical tail (yaw)", parent: "airframe", type: "extrude", points: [[-1.7, 0], [-2.6, 1.35], [-3.0, 1.35], [-3.0, 0]], depth: 0.06, pos: [0, y + 0.38, 0], material: "metal", color: "#98a2b3" },
        { id: "rudder", group: "rudders", label: "Rudder (yaw)", parent: "fin", type: "box", size: [0.2, 0.75, 0.06], pos: [-3.0, y + 0.38 + 0.55, 0], color: "#d97757" },
      ]),
    // engines: nozzles at the tail, afterburner flame as each nozzle's child
    ...(twin ? [0.24, -0.24] : [0]).flatMap((z, i) => [
      { id: `nozzle-${i + 1}`, group: "nozzles", label: i === 0 ? "Engine nozzles (thrust)" : undefined, parent: "airframe", type: "cylinder", size: [0.23, 0.2, 0.5], rot: [0, 0, 90], pos: [-3.25, y, z], material: "steel", color: "#5b6170" },
      { id: `flame-${i + 1}`, group: "afterburner", label: i === 0 ? "Afterburner flame" : undefined, parent: `nozzle-${i + 1}`, type: "cone", size: [0.19, 1.5], rot: [0, 0, 90], pos: [-4.25, y, z], shader: "flame", anim: { type: "pulse", amp: 0.12, speed: 12 } },
    ]),
    ...(p.gear === true
      ? [
        { id: "gear-nose", group: "landing-gear", label: "Landing gear", parent: "airframe", type: "cylinder", size: [0.03, 0.03, 0.5], pos: [2.1, y - 0.6, 0], material: "steel" },
        { id: "wheel-nose", group: "landing-gear", parent: "gear-nose", type: "cylinder", size: [0.11, 0.11, 0.07], rot: [90, 0, 0], pos: [2.1, y - 0.86, 0], material: "rubber" },
        ...[0.6, -0.6].flatMap((z, i) => [
          { id: `gear-main-${i + 1}`, group: "landing-gear", parent: "airframe", type: "cylinder", size: [0.035, 0.035, 0.55], pos: [-0.9, y - 0.62, z], material: "steel" },
          { id: `wheel-main-${i + 1}`, group: "landing-gear", parent: `gear-main-${i + 1}`, type: "cylinder", size: [0.15, 0.15, 0.1], rot: [90, 0, 0], pos: [-0.9, y - 0.9, z], material: "rubber" },
        ]),
      ]
      : []),
  ];
  return { space: "world", floor: p.gear === true, view: "iso", labels: "callout", height: 420, parts: parts.map((q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined))), ops: [] };
};

/**
 * A high-speed electric train (Shinkansen / Vande Bharat / TGV class), rigged as one consist: the lead car is the root, trailing cars ride
 * it; each car carries its bogies and each bogie its wheels; the pantograph is hinged on the lead roof under the overhead line. Rails,
 * sleepers and the overhead line are the ground, not the train. Written in world space (forward +x). Params: cars 1-4 (default 2).
 */
RECIPES["bullet-train"] = (p) => {
  const cars = clampInt(p.cars, 1, 4, 2);
  const L = 5, gap = 0.32, bodyY = 0.97, bodyH = 1.0, bodyW = 0.95, bottom = bodyY - bodyH / 2, wheelR = 0.17, railTop = 0.07;
  const step = L + gap, back = -(cars - 1) * step - L / 2 - (cars > 1 ? 2.2 : 0), front = L / 2 + 2.3;
  const nose = (dir: 1 | -1) => [[0, bottom], [2.15, bottom], [2.25, bottom + 0.06], [2.1, bottom + 0.17], [1.55, bottom + 0.42], [0.85, bottom + 0.78], [0.3, bottom + 0.97], [0, bottom + bodyH]].map(([x, y]) => [dir * x!, y!]);
  const parts: Array<Record<string, unknown>> = [];
  for (let c = 0; c < cars; c++) {
    const x = -c * step, id = c === 0 ? "car-1" : `car-${c + 1}`;
    parts.push({ id, group: "cars", label: c === 0 ? "Passenger cars" : undefined, ...(c ? { parent: "car-1" } : {}), type: "box", size: [L, bodyH, bodyW], bevel: 0.35, pos: [x, bodyY, 0], material: "white", color: "#f3f5f8" });
    parts.push({ id: `windows-${c + 1}`, group: "windows", parent: id, type: "box", size: [L - 0.5, 0.22, bodyW + 0.01], bevel: 0, pos: [x, bodyY + 0.12, 0], material: "glass", color: "#1d2a3a" });
    parts.push({ id: `stripe-${c + 1}`, group: "cars", parent: id, type: "box", size: [L - 0.02, 0.07, bodyW + 0.012], bevel: 0, pos: [x, bodyY - 0.16, 0], color: "#2563eb" });
    if (c > 0) parts.push({ id: `gangway-${c}`, group: "cars", parent: id, type: "box", size: [gap + 0.06, 0.8, 0.78], bevel: 0.2, pos: [x + L / 2 + gap / 2, bodyY, 0], material: "dark" });
    for (const [b, bx] of [[1, x + 1.75], [2, x - 1.75]] as const) {
      const bid = `bogie-${c + 1}-${b}`;
      parts.push({ id: bid, group: "bogies", label: c === 0 && b === 1 ? "Bogies" : undefined, parent: id, type: "box", size: [1.25, 0.13, 0.62], bevel: 0.3, pos: [bx, bottom - 0.08, 0], material: "dark", color: "#3a4152" });
      for (const [a, ax] of [[1, bx + 0.42], [2, bx - 0.42]] as const) for (const [w, z] of [[1, 0.21], [2, -0.21]] as const)
        parts.push({ id: `wheel-${c + 1}-${b}-${a}-${w}`, group: "wheels", label: c === 0 && b === 1 && a === 1 && w === 1 ? "Wheels" : undefined, parent: bid, type: "cylinder", size: [wheelR, wheelR, 0.06], rot: [90, 0, 0], pos: [ax, railTop + wheelR, z], material: "steel", color: "#8a919e" });
    }
  }
  // streamlined noses (and a tail nose on a multi-car set): a side profile extruded across the width, edges rounded
  parts.push({ id: "nose", group: "nose", label: "Aerodynamic nose", parent: "car-1", type: "extrude", points: nose(1), depth: bodyW, bevel: 0.12, pos: [L / 2, 0, 0], material: "white", color: "#f3f5f8" });
  // The cab glass lies ON the nose: the roof segment of the nose's own outline above x = 0.55 gives the slope, and the 0.12 bevel pushes the
  // drawn surface out along that segment's normal, so the glass sits just outside it (half its thickness plus a hair).
  {
    const outline = nose(1) as Array<[number, number]>, gx = 0.55, bevel = 0.12, half = 0.025;
    const k = outline.findIndex((q, i) => i > 0 && outline[i - 1]![0] >= gx && q[0] <= gx && q[1] > outline[i - 1]![1]);
    const [ax, ay] = outline[k - 1] as [number, number], [bx, by] = outline[k] as [number, number];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy), t = (ax - gx) / (ax - bx);
    const nx = dy / len, ny = -dx / len, y = ay + t * dy, off = bevel + half + 0.005;
    parts.push({ id: "windscreen", group: "cab", label: "Driver's cab", parent: "nose", type: "box", size: [0.62, 2 * half, 0.62], rot: [0, 0, -Math.asin(nx) * 180 / Math.PI], pos: [L / 2 + gx + nx * off, y + ny * off, 0], material: "glass", color: "#1d2a3a" });
  }
  if (cars > 1) parts.push({ id: "tail-nose", group: "nose", parent: `car-${cars}`, type: "extrude", points: nose(-1), depth: bodyW, bevel: 0.12, pos: [-(cars - 1) * step - L / 2, 0, 0], material: "white", color: "#f3f5f8" });
  // pantograph: a hinged two-arm frame that presses a carbon strip up against the overhead line
  const px = -1.4, roof = bodyY + bodyH / 2, wireY = roof + 0.62;
  parts.push({ id: "panto-base", group: "pantograph", label: "Pantograph (collects 25 kV)", parent: "car-1", type: "box", size: [0.42, 0.06, 0.34], pos: [px, roof + 0.03, 0], material: "dark" });
  parts.push({ id: "panto-lower", group: "pantograph", parent: "panto-base", type: "box", size: [0.04, 0.44, 0.04], bevel: 0, rot: [0, 0, -52], pos: [px + 0.17, roof + 0.2, 0], material: "steel" });
  parts.push({ id: "panto-upper", group: "pantograph", parent: "panto-lower", type: "box", size: [0.035, 0.4, 0.035], bevel: 0, rot: [0, 0, 55], pos: [px + 0.18, roof + 0.43, 0], material: "steel" });
  parts.push({ id: "panto-strip", group: "pantograph", parent: "panto-upper", type: "box", size: [0.07, 0.035, 0.56], bevel: 0, pos: [px + 0.02, wireY - 0.03, 0], color: "#222" });
  // the ground: rails, sleepers, and the overhead line (not part of the train's rig)
  const len = front - back + 4, mid = (front + back) / 2;
  parts.push({ id: "overhead-line", group: "overhead-line", label: "Overhead line (25 kV AC)", type: "cylinder", size: [0.012, 0.012, len], rot: [0, 0, 90], pos: [mid, wireY, 0], color: "#d97757" });
  for (const [r, z] of [[1, 0.21], [2, -0.21]] as const) parts.push({ id: `rail-${r}`, group: "track", label: r === 1 ? "Rails" : undefined, type: "box", size: [len, railTop, 0.05], bevel: 0, pos: [mid, railTop / 2, z], material: "steel", color: "#9aa1ad" });
  parts.push({ id: "sleeper", group: "track", type: "box", size: [0.14, 0.04, 0.72], bevel: 0, pos: [mid - len / 2 + 0.3, 0.02, 0], color: "#6b5a4a" });
  for (const part of parts) {
    if (part.group === "track" || part.group === "overhead-line")
      Object.assign(part,{role:"ground",entity:part.id === "sleeper" ? "track/sleepers" : part.group === "track" ? "track/rails" : "overhead-line"});
    else if (part.group === "cars" && String(part.id).startsWith("car-")) part.entity = "train/" + part.id;
  }
  return { space: "world", view: "iso", labels: "callout", height: 400, parts: parts.map((q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined))), ops: [{ op: "array", of: "sleeper", count: Math.min(48, Math.round((len - 0.6) / 0.6)), offset: [0.6, 0, 0] }] };
};

/**
 * The human arm, rigged the way anatomy works (the pattern for limbs, joints and muscles): the humerus is the root; the forearm (ulna,
 * carrying the radius and the hand) hinges at the elbow; the biceps (front) and triceps (back) are LIVE LINKS from origin to insertion,
 * so they shorten and bulge, or lengthen and thin, as the elbow flexes. Flexion turns the forearm toward the biceps' side (front, +z).
 */
RECIPES["human-arm"] = () => ({
  space: "world", view: "side", labels: "callout", height: 420, floor: false,
  parts: [
    { id: "humerus", group: "bones", label: "Humerus", type: "cylinder", size: [0.055, 0.045, 0.9], pos: [0, 1.45, 0], color: "#ece4d0", material: "ceramic" },
    { id: "shoulder", group: "joints", label: "Shoulder joint (ball and socket)", parent: "humerus", type: "sphere", size: [0.085], pos: [0, 1.9, 0], color: "#ece4d0", material: "ceramic" },
    { id: "elbow", group: "joints", label: "Elbow joint (hinge)", parent: "humerus", type: "sphere", size: [0.062], pos: [0, 1.0, 0], color: "#ece4d0", material: "ceramic" },
    { id: "ulna", group: "bones", label: "Ulna", parent: "humerus", type: "cylinder", size: [0.036, 0.028, 0.8], pos: [-0.025, 0.6, 0], pivotAt: "@elbow.center", color: "#e3d9c2", material: "ceramic" },
    { id: "radius", group: "bones", label: "Radius", parent: "ulna", type: "cylinder", size: [0.028, 0.036, 0.8], pos: [0.03, 0.6, 0.012], color: "#e3d9c2", material: "ceramic" },
    { id: "hand", group: "hand", label: "Hand", parent: "ulna", type: "box", size: [0.1, 0.17, 0.04], bevel: 0.6, pos: [0, 0.115, 0.005], color: "#e8b996" },
    { id: "biceps", group: "muscles", label: "Biceps (flexor: bends the elbow)", type: "capsule", size: [0.055], link: [{ at: "humerus.top", offset: [0, -0.06, 0.05] }, { at: "radius.top", offset: [0, -0.1, 0.045] }], bulge: true, color: "#c0392b", material: "plastic" },
    { id: "triceps", group: "muscles", label: "Triceps (extensor: straightens it)", type: "capsule", size: [0.05], link: [{ at: "humerus.top", offset: [0, -0.04, -0.055] }, { at: "ulna.top", offset: [0, 0.03, -0.05] }], bulge: true, color: "#a93226", material: "plastic" },
  ],
  ops: [],
  // flexion: the forearm turns toward the biceps' side (front), about the elbow's hinge axis (x)
  timeline: { duration: 4, loop: true, tracks: [{ target: "ulna", keys: [{ t: 0, rot: [0, 0, 0] }, { t: 1.8, rot: [-120, 0, 0], ease: "inout" }, { t: 2.4, rot: [-120, 0, 0] }, { t: 4, rot: [0, 0, 0], ease: "inout" }] }] },
});

// ---------------------------------------------------------------- molecules (ball and stick, VSEPR)
const COV: Record<string, number> = { H: 31, He: 28, Li: 128, Be: 96, B: 84, C: 76, N: 71, O: 66, F: 57, Ne: 58, Na: 166, Mg: 141, Al: 121, Si: 111, P: 107, S: 105, Cl: 102, Ar: 106, K: 203, Ca: 176, Br: 120, Kr: 116, I: 139, Xe: 140 };
const CPK: Record<string, string> = { H: "#f4f4f4", C: "#3a3f47", N: "#3b6fe0", O: "#e5484d", F: "#7ed957", Cl: "#30c48d", Br: "#a33b2f", I: "#7a3fb8", S: "#ffd23f", P: "#ff8a3d", B: "#f4a78a", Si: "#d9b28c", Xe: "#4fc3d9", Kr: "#5cc7e0", He: "#d9ffff", Ne: "#b3e3f5", Ar: "#80d1e3", Be: "#c2ff00", Li: "#cc80ff", Na: "#ab5cf2", K: "#8f40d4", Mg: "#8aff00", Ca: "#3dff00", Al: "#bfa6a6" };
const ELEMENT_NAMES: Record<string, string> = { H: "Hydrogen", C: "Carbon", N: "Nitrogen", O: "Oxygen", F: "Fluorine", Cl: "Chlorine", Br: "Bromine", I: "Iodine", S: "Sulfur", P: "Phosphorus", B: "Boron", Si: "Silicon", Xe: "Xenon", Be: "Beryllium", Li: "Lithium", Na: "Sodium", K: "Potassium", Mg: "Magnesium", Ca: "Calcium", Al: "Aluminium", He: "Helium", Ne: "Neon", Ar: "Argon", Kr: "Krypton" };
const elOf = (v: unknown): string => { const t = String(v ?? "C").trim(); const k = t.charAt(0).toUpperCase() + t.slice(1, 2).toLowerCase(); return COV[k] ? k : COV[t.charAt(0).toUpperCase()] ? t.charAt(0).toUpperCase() : "C"; };
const SCALE = 1.45; // 1 Å drawn as 1.45 units: room for the sticks between the balls
const ballR = (el: string) => 0.17 + (COV[el] ?? 76) * 0.0026;
const norm = (v: number[]) => { const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1; return [v[0]! / l, v[1]! / l, v[2]! / l]; };
const R3 = (v: number) => Math.round(v * 1e4) / 1e4;
// electron-domain directions; lone pairs take the first slots (top, then equatorial for 5 domains, then opposite axial for 6)
function domains(n: number): number[][] {
  const t = (a: number, y: number, r: number) => [r * Math.cos(a), y, r * Math.sin(a)];
  const d = Math.PI / 180;
  switch (n) {
    case 1: return [[1, 0, 0]];
    case 2: return [[0, 1, 0], [0, -1, 0]].map(([x, y, z]) => [y!, x!, z!]);
    case 3: return [[0, 1, 0], t(-30 * d, -0.5, 0.866), t(150 * d, -0.5, 0.866)].map((v) => [v[0]!, v[1]!, 0]).map((v, i) => (i === 0 ? [0, 1, 0] : [Math.cos((i === 1 ? -30 : 210) * d), Math.sin((i === 1 ? -30 : 210) * d), 0]));
    case 4: return [[0, 1, 0], t(0, -1 / 3, 0.9428), t(120 * d, -1 / 3, 0.9428), t(240 * d, -1 / 3, 0.9428)];
    case 5: return [t(0, 0, 1), t(120 * d, 0, 1), t(240 * d, 0, 1), [0, 1, 0], [0, -1, 0]];
    default: return [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
  }
}
type Atom = { el: string; pos: number[] };
type Bond = [number, number, number];
const NAMED: Record<string, () => { atoms: Atom[]; bonds: Bond[]; lone?: number[][] }> = {};
function vsepr(center: string, around: string[], lonePairs: number, orders: number[] = []): { atoms: Atom[]; bonds: Bond[]; lone: number[][] } {
  const n = Math.max(1, Math.min(6, around.length + lonePairs));
  const dirs = domains(n), lp = dirs.slice(0, lonePairs), bondDirs = dirs.slice(lonePairs, lonePairs + around.length);
  // lone pairs push bonding pairs together (NH3 107°, H2O 104.5°)
  const push = lp.reduce((a, v) => [a[0]! + v[0]!, a[1]! + v[1]!, a[2]! + v[2]!], [0, 0, 0]);
  const atoms: Atom[] = [{ el: center, pos: [0, 0, 0] }], bonds: Bond[] = [];
  bondDirs.forEach((v, i) => {
    const u = lonePairs && n === 4 ? norm([v[0]! - push[0]! * 0.045, v[1]! - push[1]! * 0.045, v[2]! - push[2]! * 0.045]) : v;
    const el = around[i]!, L = ((COV[center] ?? 76) + (COV[el] ?? 76)) / 100 * (orders[i] === 2 ? 0.87 : orders[i] === 3 ? 0.78 : 1);
    atoms.push({ el, pos: [u[0]! * L, u[1]! * L, u[2]! * L] });
    bonds.push([0, i + 1, orders[i] ?? 1]);
  });
  return { atoms, bonds, lone: lp };
}
const ring6 = (rC: number, rH: number) => { const atoms: Atom[] = [], bonds: Bond[] = []; for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; atoms.push({ el: "C", pos: [rC * Math.cos(a), 0, rC * Math.sin(a)] }); } for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; atoms.push({ el: "H", pos: [rH * Math.cos(a), 0, rH * Math.sin(a)] }); bonds.push([i, (i + 1) % 6, i % 2 ? 1 : 2], [i, i + 6, 1]); } return { atoms, bonds }; };
Object.assign(NAMED, {
  water: () => vsepr("O", ["H", "H"], 2), ammonia: () => vsepr("N", ["H", "H", "H"], 1), methane: () => vsepr("C", ["H", "H", "H", "H"], 0),
  "carbon-dioxide": () => vsepr("C", ["O", "O"], 0, [2, 2]), "boron-trifluoride": () => vsepr("B", ["F", "F", "F"], 0), "beryllium-chloride": () => vsepr("Be", ["Cl", "Cl"], 0),
  "phosphorus-pentachloride": () => vsepr("P", ["Cl", "Cl", "Cl", "Cl", "Cl"], 0), "sulfur-hexafluoride": () => vsepr("S", ["F", "F", "F", "F", "F", "F"], 0),
  "sulfur-tetrafluoride": () => vsepr("S", ["F", "F", "F", "F"], 1), "chlorine-trifluoride": () => vsepr("Cl", ["F", "F", "F"], 2), "xenon-tetrafluoride": () => vsepr("Xe", ["F", "F", "F", "F"], 2),
  "xenon-difluoride": () => vsepr("Xe", ["F", "F"], 3), "sulfur-dioxide": () => vsepr("S", ["O", "O"], 1, [2, 2]), "hydrogen-sulfide": () => vsepr("S", ["H", "H"], 2),
  ethene: () => { const c = 0.67, h = 1.09, a = (121.5 * Math.PI) / 180; const atoms: Atom[] = [{ el: "C", pos: [c, 0, 0] }, { el: "C", pos: [-c, 0, 0] }]; for (const s of [1, -1]) for (const u of [1, -1]) atoms.push({ el: "H", pos: [s * (c - h * Math.cos(a)), u * h * Math.sin(a), 0] }); return { atoms, bonds: [[0, 1, 2], [0, 2, 1], [0, 3, 1], [1, 4, 1], [1, 5, 1]] }; },
  ethyne: () => ({ atoms: [{ el: "C", pos: [0.6, 0, 0] }, { el: "C", pos: [-0.6, 0, 0] }, { el: "H", pos: [1.66, 0, 0] }, { el: "H", pos: [-1.66, 0, 0] }], bonds: [[0, 1, 3], [0, 2, 1], [1, 3, 1]] }),
  ethane: () => { const c = 0.765, atoms: Atom[] = [{ el: "C", pos: [c, 0, 0] }, { el: "C", pos: [-c, 0, 0] }], bonds: Bond[] = [[0, 1, 1]]; for (const [s, k0] of [[1, 0], [-1, 60]] as const) for (let k = 0; k < 3; k++) { const a = ((k * 120 + k0) * Math.PI) / 180; atoms.push({ el: "H", pos: [s * (c + 0.36), 1.03 * Math.cos(a), 1.03 * Math.sin(a)] }); bonds.push([s > 0 ? 0 : 1, atoms.length - 1, 1]); } return { atoms, bonds }; },
  benzene: () => ring6(1.39, 2.48),
});
const MOL_ALIAS: Record<string, string> = { h2o: "water", nh3: "ammonia", ch4: "methane", co2: "carbon-dioxide", bf3: "boron-trifluoride", becl2: "beryllium-chloride", pcl5: "phosphorus-pentachloride", sf6: "sulfur-hexafluoride", sf4: "sulfur-tetrafluoride", clf3: "chlorine-trifluoride", xef4: "xenon-tetrafluoride", xef2: "xenon-difluoride", so2: "sulfur-dioxide", h2s: "hydrogen-sulfide", c2h4: "ethene", ethylene: "ethene", c2h2: "ethyne", acetylene: "ethyne", c2h6: "ethane", c6h6: "benzene" };
/** The VSEPR shape name for a central atom with this many bonded atoms and lone pairs. */
const SHAPES: Record<string, string> = { "2,0": "linear", "3,0": "trigonal planar", "2,1": "bent", "4,0": "tetrahedral", "3,1": "trigonal pyramidal", "2,2": "bent", "5,0": "trigonal bipyramidal", "4,1": "see-saw", "3,2": "T-shaped", "2,3": "linear", "6,0": "octahedral", "5,1": "square pyramidal", "4,2": "square planar" };

/**
 * A molecule, ball and stick: CPK colours, sizes from covalent radii, bond lengths from radii (shortened for double/triple bonds),
 * VSEPR geometry from the central atom, its neighbours and lone pairs (lone pairs drawn as translucent lobes and squeezing bond angles).
 * params: {"name":"water"|"ch4"|"sf6"|"benzene"...} or {"center":"S","around":["F",...],"lonePairs":0,"orders":[1,...]} or
 * {"atoms":[{"el":"C","pos":[x,y,z] in Å}],"bonds":[[i,j,order]]} (bonds found by distance when omitted). The central atom is the root;
 * every other atom, bond and lobe is its child, so the molecule turns as one.
 */
RECIPES.molecule = (p) => {
  const key = String(p.name ?? "").toLowerCase().trim().replace(/\s+/g, "-");
  let m: { atoms: Atom[]; bonds: Bond[]; lone?: number[][] } | undefined = NAMED[MOL_ALIAS[key] ?? key]?.();
  if (!m && Array.isArray(p.around)) m = vsepr(elOf(p.center), (p.around as unknown[]).slice(0, 6).map(elOf), clampInt(p.lonePairs, 0, 4, 0), Array.isArray(p.orders) ? (p.orders as unknown[]).map((o) => clampInt(o, 1, 3, 1)) : []);
  if (!m && Array.isArray(p.atoms)) {
    const atoms: Atom[] = (p.atoms as Array<Record<string, unknown>>).slice(0, 60).map((a) => ({ el: elOf(a?.el ?? a?.element), pos: Array.isArray(a?.pos) ? (a.pos as unknown[]).slice(0, 3).map((v) => Number(v) || 0) : [0, 0, 0] }));
    const bonds: Bond[] = Array.isArray(p.bonds) ? (p.bonds as unknown[][]).filter((b) => Array.isArray(b) && b.length >= 2).map((b) => [clampInt(b[0], 0, atoms.length - 1, 0), clampInt(b[1], 0, atoms.length - 1, 0), clampInt(b[2], 1, 3, 1)] as Bond).filter((b) => b[0] !== b[1]) : [];
    if (!bonds.length) for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) { const d = Math.hypot(...[0, 1, 2].map((k) => atoms[i]!.pos[k]! - atoms[j]!.pos[k]!)); if (d < (((COV[atoms[i]!.el] ?? 76) + (COV[atoms[j]!.el] ?? 76)) / 100) * 1.2) bonds.push([i, j, 1]); }
    m = { atoms, bonds };
  }
  if (!m) m = NAMED.water!();
  const parts: Array<Record<string, unknown>> = [];
  const P = (a: Atom) => a.pos.map((v) => R3(v * SCALE));
  const seen = new Set<string>();
  m.atoms.forEach((a, i) => {
    const first = !seen.has(a.el); seen.add(a.el);
    parts.push({ id: i === 0 ? "atom-0" : `atom-${i}`, group: (ELEMENT_NAMES[a.el] ?? a.el).toLowerCase(), label: first ? `${ELEMENT_NAMES[a.el] ?? a.el} (${a.el})` : undefined, ...(i ? { parent: "atom-0" } : {}), type: "sphere", size: [R3(ballR(a.el))], pos: P(a), color: CPK[a.el] ?? "#c0c4cc", material: "plastic" });
  });
  m.bonds.forEach(([i, j, order], k) => {
    const a = P(m!.atoms[i]!), b = P(m!.atoms[j]!), d = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1, u = d.map((v) => v / len);
    // sticks side by side for double and triple bonds, in a plane that is not along the bond
    const ref = Math.abs(u[1]!) < 0.9 ? [0, 1, 0] : [1, 0, 0], side = norm([u[1]! * ref[2]! - u[2]! * ref[1]!, u[2]! * ref[0]! - u[0]! * ref[2]!, u[0]! * ref[1]! - u[1]! * ref[0]!]);
    const offs = order === 1 ? [0] : order === 2 ? [-0.075, 0.075] : [-0.11, 0, 0.11];
    offs.forEach((o, s) => parts.push({ id: `bond-${k + 1}${offs.length > 1 ? `-${s + 1}` : ""}`, group: "bonds", label: k === 0 && s === 0 ? "Covalent bonds" : undefined, parent: "atom-0", type: "cylinder", size: [order === 1 ? 0.07 : 0.045, order === 1 ? 0.07 : 0.045, R3(len)], pos: [0, 1, 2].map((q) => R3((a[q]! + b[q]!) / 2 + side[q]! * o)), axis: u, color: "#c9ced8", material: "plastic" }));
  });
  (m.lone ?? []).forEach((v, k) => parts.push({ id: `lone-pair-${k + 1}`, group: "lone-pairs", label: k === 0 ? "Lone pairs" : undefined, parent: "atom-0", type: "sphere", size: [0.32], scale: [0.75, 1.5, 0.75], axis: norm(v), pos: v.map((c) => R3(c * 0.5 * SCALE)), color: "#b48cff", material: "glass" }));
  const shape = m.lone !== undefined ? SHAPES[`${m.bonds.length},${m.lone.length}`] : undefined;
  return { space: "world", floor: false, view: "iso", always: true, labels: "callout", height: 380, ...(shape ? { title: shape } : {}), parts: parts.map((q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined))), ops: [] };
};

/** Recipes as plain parts (for tests and tooling). */
export function recipeParts(id: string, params: Record<string, unknown> = {}): Scene3DPart[] | undefined {
  const r = RECIPES[id]?.(params);
  return r ? (r.parts as unknown as Scene3DPart[]) : undefined;
}

/** Turbofan shell profiles: [radius, position along the axis], each relative to its shell's centre (so the inspector sees where it is). */
const NACELLE = [[1.1, -1.625], [1.19, -0.875], [1.23, 0.025], [1.21, 0.925], [1.13, 1.545], [1.05, 1.625], [1.01, 1.525], [1.05, 0.925], [1.07, 0.025], [1.05, -0.875], [0.99, -1.575], [1.1, -1.625]];
const CASING = [[0.47, -1.44], [0.57, -0.72], [0.6, 0.38], [0.53, 1.44], [0.49, 1.44], [0.56, 0.38], [0.53, -0.72], [0.43, -1.42], [0.47, -1.44]];
const NOZZLE = [[0.45, -0.275], [0.48, 0.275], [0.44, 0.275], [0.41, -0.255], [0.45, -0.275]];

/**
 * A high-bypass turbofan, cut open: everything turns about one axis (x, intake at +x, exhaust at -x), so it can never come apart. The
 * nacelle and core casing are see-through; the fan, compressor and turbine spin on the shaft; two air streams show the cold bypass air
 * and the core air that is squeezed, burned and blown out. About 1 unit = 1 m. Params: stages 3-6 (compressor), blades 12-24 (fan).
 */
RECIPES["jet-engine"] = (p) => {
  const stages = clampInt(p.stages, 3, 6, 4);
  const fanBlades = clampInt(p.blades, 12, 24, 14);
  // Every rotor is a disc spinning about its own axis (x); its blades are its children, so they turn with it about the engine axis.
  const turn = (speed: number) => ({ type: "spin", axis: "self", speed });
  const parts: Array<Record<string, unknown>> = [
    // stationary shells (see-through so the inside reads)
    { id: "nacelle", group: "nacelle", label: "Nacelle and intake", type: "lathe", rot: [0, 0, -90], pos: [0.575, 0, 0], material: "cowl",
      points: NACELLE },
    { id: "core-casing", group: "casing", label: "Core casing", type: "lathe", rot: [0, 0, -90], pos: [-0.18, 0, 0], material: "casing",
      points: CASING },
    { id: "nozzle", group: "nozzle", label: "Exhaust nozzle", type: "lathe", rot: [0, 0, -90], pos: [-1.875, 0, 0], material: "steel",
      points: NOZZLE },
    { id: "tail-cone", group: "nozzle", type: "cone", size: [0.24, 0.62], rot: [0, 0, 90], pos: [-1.95, 0, 0], material: "steel" },
    // the spool: fan at the front, compressor, combustor, turbine, all on one shaft
    { id: "shaft", group: "shaft", label: "Shaft (joins turbine to fan)", type: "cylinder", size: [0.06, 0.06, 3.55], axis: "x", pos: [-0.05, 0, 0], material: "chrome", anim: turn(4) },
    { id: "fan-hub", group: "fan", label: "Fan", type: "cylinder", size: [0.3, 0.3, 0.22], axis: "x", pos: [1.6, 0, 0], material: "dark", anim: turn(3) },
    { id: "spinner", group: "fan", parent: "fan-hub", type: "cone", size: [0.3, 0.46], rot: [0, 0, -90], pos: [1.92, 0, 0], material: "dark" },
    { id: "fan-blade", group: "fan", parent: "fan-hub", type: "box", size: [0.24, 0.72, 0.04], pos: [1.6, 0.66, 0], rot: [0, 30, 0], material: "titanium" },
  ];
  const ops: Array<Record<string, unknown>> = [{ op: "radial", of: "fan-blade", count: fanBlades, axis: "x", center: [1.6, 0, 0] }];
  // compressor: discs get bigger and blades shorter towards the back, because the air is squeezed into a smaller space
  for (let i = 0; i < stages; i++) {
    const k = i / Math.max(1, stages - 1), x = +(1.1 - 0.8 * k).toFixed(3), hub = +(0.2 + 0.12 * k).toFixed(3), span = +(0.31 - 0.12 * k).toFixed(3);
    parts.push(
      { id: `comp-disc-${i + 1}`, group: "compressor", label: i === 0 ? "Compressor (squeezes the air)" : undefined, type: "cylinder", size: [hub, hub, 0.06], axis: "x", pos: [x, 0, 0], material: "steel", anim: turn(5) },
      { id: `comp-blade-${i + 1}`, group: "compressor", parent: `comp-disc-${i + 1}`, type: "box", size: [0.08, span, 0.025], pos: [x, +(hub + span / 2).toFixed(3), 0], rot: [0, 38, 0], material: "aluminium" },
    );
    ops.push({ op: "radial", of: `comp-blade-${i + 1}`, count: 10, axis: "x", center: [x, 0, 0] });
  }
  parts.push(
    { id: "combustor", group: "combustor", label: "Combustor (fuel burns here)", type: "torus", size: [0.36, 0.09], axis: "x", pos: [0.02, 0, 0], material: "hot" },
    { id: "injector", group: "combustor", type: "cylinder", size: [0.025, 0.025, 0.12], axis: "x", pos: [0.14, 0.36, 0], material: "copper" },
  );
  ops.push({ op: "radial", of: "injector", count: 8, axis: "x", center: [0.14, 0, 0] });
  // turbine: hot gas spins it, and the shaft carries that turn forward to the compressor and fan
  [-0.36, -0.58, -0.8].forEach((x, i) => {
    const span = +(0.2 + i * 0.02).toFixed(3);
    parts.push(
      { id: `turb-disc-${i + 1}`, group: "turbine", label: i === 0 ? "Turbine (drives the shaft)" : undefined, type: "cylinder", size: [0.27, 0.27, 0.07], axis: "x", pos: [x, 0, 0], material: "steel", anim: turn(5) },
      { id: `turb-blade-${i + 1}`, group: "turbine", parent: `turb-disc-${i + 1}`, type: "box", size: [0.09, span, 0.03], pos: [x, +(0.27 + span / 2).toFixed(3), 0], rot: [0, -38, 0], material: "hot-metal" },
    );
    ops.push({ op: "radial", of: `turb-blade-${i + 1}`, count: 11, axis: "x", center: [x, 0, 0] });
  });
  // the air: cold bypass air around the core, core air through it (squeezed, burned, out)
  parts.push(
    { id: "bypass-air", group: "airflow", label: "Bypass air (most of the thrust)", type: "stream", size: [0.05, 12], points: [[2.6, 0.84, 0], [1.2, 0.84, 0], [-0.2, 0.83, 0], [-1.1, 0.78, 0], [-2.2, 0.74, 0]], shader: "flow", color: "#5fb4ff", anim: { type: "travel", speed: 0.22 } },
    { id: "core-air", group: "airflow", label: "Core air", type: "stream", size: [0.045, 12], points: [[2.6, 0.36, 0], [1.3, 0.4, 0], [0.6, 0.38, 0], [0.02, 0.36, 0], [-0.7, 0.36, 0], [-1.7, 0.3, 0], [-2.6, 0.22, 0]], shader: "flow", color: "#ff8a3d", anim: { type: "travel", speed: 0.22, phase: 0.05 } },
  );
  ops.push({ op: "mirror", of: "bypass-air", axis: "y" }, { op: "mirror", of: "core-air", axis: "y" });
  return {
    space: "world", floor: false, view: "iso", always: true, labels: "callout", height: 420,
    materials: {
      cowl: { color: "#c9d1dc", metalness: 0.4, roughness: 0.35, opacity: 0.2 },
      casing: { color: "#aab4c2", metalness: 0.5, roughness: 0.35, opacity: 0.28 },
      titanium: { color: "#9aa6b6", metalness: 0.85, roughness: 0.3 },
      hot: { color: "#ff7a2f", emissive: 0.9, roughness: 0.5 },
      "hot-metal": { color: "#c98a4b", metalness: 0.8, roughness: 0.35 },
    },
    parts: parts.map((q) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined))),
    ops,
  };
};

RECIPES["tesla-roadster"] = roadsterRecipe;
