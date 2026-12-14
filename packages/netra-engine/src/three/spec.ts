import {resolveDrivers,type ResolvedDriver} from "./drivers.js";
import { deformShape, generateShape, shapeParameters, type Shape } from "./shapes.js";
import { ENTITY_PATH, resolveOwnership, entityPaths } from "./entities.js";
/**
 * 3D scene spec: the compact, deterministic description a model writes instead of
 * Three.js code. `normalizeScene3D` clamps and repairs anything untrusted (unknown
 * asset names are PREDICTED like icons, bad numbers are clamped, oversize lists are
 * cut), so the engine only ever sees a safe, bounded spec.
 */
import { noteRepair, withRepairs, type SceneRepair } from "./repairs.js";
import { isTrustedModuleUrl } from "../constants/trustedCdnHosts.js";
import { applyOps, eulerToQuat, MAX_PARTS, qMul, rotateVec } from "./ops.js";
/** Largest serialised scene (characters). Scenes are stored in cloud storage and referenced by pointer, so this is generous. */
export const SCENE_MAX_CHARS = 480_000;
import { sanitizeSdf as sanitizeSdfJs } from "./sdf.generated.js";
/** The SDF cleaner's signature (it is plain JavaScript): `notes` receives a line for everything it could not honour exactly. */
const sanitizeSdf = sanitizeSdfJs as (node: unknown, budget?: { n: number }, depth?: number, notes?: string[] | null) => ReturnType<typeof sanitizeSdfJs>;
import { sanitizeEdits } from "./meshkit.generated.js";
import { resolveHierarchy } from "./hierarchy.js";
import { applyRig, normalizeRig, type RigEntry } from "./rig.js";
import { boxOf, halfExtents, localAnchor, parseAxis, parseRef, resolveAttachments, worldAnimAxis, worldFrames, type Attachments, type Mate } from "./anchors.js";
import { applyModifiers, partShape, validModifier, MAX_MODIFIERS, type SdfNode } from "./sdfParts.js";
import { cleanLatex } from "../math/katex.js";
import { RECIPES } from "./recipes.js";
import { RECIPE_DESCS } from "./recipeDescs.js";

/** The Three.js release the engine is built and tested against. */
export const THREE_VERSION = "0.187.0";

export interface ThreeConfig {
  /** Three.js version to load. Default {@link THREE_VERSION}. */
  version?: string;
  /** npm CDN base (must be a trusted, version-pinned host). Default jsDelivr. */
  cdn?: string;
}

let threeConfig: Required<ThreeConfig> = { version: THREE_VERSION, cdn: "https://cdn.jsdelivr.net/npm" };

/** Override the Three.js version or CDN (e.g. a mirror you control). Invalid values are ignored. */
export function configureThree(config: ThreeConfig): void {
  const next = { ...threeConfig, ...config };
  if (!/^\d+\.\d+\.\d+$/.test(next.version)) return;
  if (!isTrustedModuleUrl(`${next.cdn.replace(/\/$/, "")}/three@${next.version}/build/three.webgpu.js`)) return;
  threeConfig = { version: next.version, cdn: next.cdn.replace(/\/$/, "") };
}

export function getThreeConfig(): Required<ThreeConfig> {
  return threeConfig;
}

/** Import map JSON: `three` is the WebGPU build (WebGPURenderer with automatic WebGL2 fallback). */
export function threeImportMap(): string {
  const base = `${threeConfig.cdn}/three@${threeConfig.version}`;
  return JSON.stringify({
    imports: {
      three: `${base}/build/three.webgpu.js`,
      "three/webgpu": `${base}/build/three.webgpu.js`,
      "three/tsl": `${base}/build/three.tsl.js`,
      "three/addons/": `${base}/examples/jsm/`,
    },
  });
}

/** `modulepreload` hints for the Three.js files every scene needs. They start the downloads in parallel with parsing instead of one after another (webgpu imports core). */
export function threePreloadLinks(options: { tsl?: boolean } = {}): string {
  const base = `${threeConfig.cdn}/three@${threeConfig.version}`;
  const files = [`${base}/build/three.webgpu.js`, `${base}/build/three.core.js`, `${base}/examples/jsm/controls/OrbitControls.js`];
  if (options.tsl) files.push(`${base}/build/three.tsl.js`);
  return files.map((f) => `<link rel="modulepreload" href="${f}" crossorigin>`).join("");
}

export type Scene3DPrim = "box" | "sphere" | "cylinder" | "cone" | "torus" | "capsule" | "plane" | "ring" | "lathe" | "extrude" | "tube" | "stream" | "ribbon" | "pipe" | "spring" | "screw" | "gear" | "polymesh" | "loft" | "proc" | "obj" | "arrow" | "sdf" | "mesh";
export const SCENE3D_PRIMS: readonly Scene3DPrim[] = ["box", "sphere", "cylinder", "cone", "torus", "capsule", "plane", "ring", "lathe", "extrude", "tube", "stream", "ribbon", "pipe", "spring", "screw", "gear", "polymesh", "loft", "proc", "obj", "arrow", "sdf", "mesh"];

/**
 * A path, written the way a person would describe it: points [x, y, z] and arcs, in order.
 *   [[-8, 0, 0], [0, 0, 0], { "arc": { "center": [0, 4, 0], "radius": 4, "from": -90, "to": 150, "axis": "z" } }]
 * An arc about axis "z" runs in the x-y plane (angle 0 = +x, 90 = +y); about "x" in the y-z plane (0 = +y, 90 = +z); about "y" in the
 * z-x plane (0 = +z, 90 = +x). Arcs are expanded to points every 7.5 degrees. At most 96 points.
 */
export function expandPath(raw: unknown): number[][] {
  const out: number[][] = [];
  const items = Array.isArray(raw) ? raw.slice(0, 64) : [];
  for (const it of items) {
    if (out.length >= 96) break;
    if (Array.isArray(it) && it.length >= 2) { out.push([num(it[0], -200, 200, 0), num(it[1], -200, 200, 0), num(it[2], -200, 200, 0)]); continue; }
    const arc = it && typeof it === "object" ? (it as { arc?: Record<string, unknown> }).arc : undefined;
    if (!arc || typeof arc !== "object") continue;
    const c = Array.isArray(arc.center) ? arc.center.map((v) => num(v, -200, 200, 0)) : [0, 0, 0];
    const r = num(arc.radius, 0.01, 200, 1), from = num(arc.from, -1080, 1080, 0), to = num(arc.to, -1080, 1080, 90);
    const axis = arc.axis === "x" || arc.axis === "y" ? arc.axis : "z";
    const steps = Math.max(2, Math.min(96, Math.ceil(Math.abs(to - from) / 7.5)));
    for (let k = 0; k <= steps && out.length < 96; k++) {
      const a = ((from + ((to - from) * k) / steps) * Math.PI) / 180, u = Math.cos(a) * r, v = Math.sin(a) * r;
      const p = axis === "z" ? [c[0]! + u, c[1]! + v, c[2]!] : axis === "x" ? [c[0]!, c[1]! + u, c[2]! + v] : [c[0]! + v, c[1]!, c[2]! + u];
      const last = out[out.length - 1];
      if (last && Math.hypot(last[0]! - p[0]!, last[1]! - p[1]!, last[2]! - p[2]!) < 1e-4) continue;
      out.push(p.map((x) => Math.round(x * 1e4) / 1e4));
    }
  }
  return out;
}
export const SCENE3D_ROLES = ["blade", "vessel", "duct", "enclosure", "wheel", "shaft", "ground"] as const;
export const SCENE3D_MATERIALS = ["white", "dark", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink", "metal", "chrome", "steel", "gold", "copper", "aluminium", "plastic", "plastic-matte", "rubber", "ceramic", "wood", "water", "glass", "ice", "emissive"] as const;

export const SCENE3D_SHADERS = ["fresnel-glow", "atmosphere", "hologram", "heat", "flame", "toon", "membrane", "glow", "flow"] as const;
export const SCENE3D_VIEWS = ["iso", "front", "side", "top", "back"] as const;
export const SCENE3D_ANIMS = ["spin", "swing", "slide", "orbit", "bob", "pulse", "beat", "travel"] as const;

export interface Scene3DAssetInfo {
  summary: string;
  /** Group ids that steps can `focus`, highlight and explode. */
  groups: string[];
  /** JSON shape of `params`, if any. */
  params?: string;
  /** Built from parts + ops (see recipes.ts) instead of engine code. */
  recipe?: boolean;
}

/** The parametric asset library. Keep in sync with `engine.js` (a test enforces it). */
export const SCENE3D_ASSETS: Record<string, Scene3DAssetInfo> = {
  rocket: { summary: "Launch vehicle with an animated exhaust flame.", groups: ["nose", "body", "window", "fins", "boosters", "engine", "exhaust"] },
  planet: { summary: "A planet with atmosphere glow and an orbiting moon.", groups: ["surface", "atmosphere", "moon", "ring"], params: '{"color?":"#2f6fe0","glow?":"#6ab7ff","ring?":true}' },
  "solar-system": { summary: "Sun and five orbiting planets, top-down.", groups: ["sun", "mercury", "venus", "earth", "mars", "jupiter"] },
  atom: { summary: "Nucleus with electrons orbiting on tilted rings.", groups: ["nucleus", "orbit-1", "electron-1", "orbit-2", "electron-2", "orbit-3", "electron-3"], params: '{"electrons?":1-4}' },
  "gear-train": { summary: "Meshing gears, signed input rpm.", groups: ["gear-a", "gear-b"], params: '{"teeth?":8-40,"driven?":6-40,"rpm?":-60..60}' },
  dna: { summary: "Rotating DNA helix with base pairs.", groups: ["strand-a", "strand-b", "rungs"] },
  propeller: { summary: "Spinning propeller with radial blade copies.", groups: ["blades", "hub", "shaft"], params: '{"blades?":2-8}', recipe: true },
  train: { summary: "Steam train with carriages, turning wheels and track.", groups: ["locomotive", "wheels", "cars", "track"], params: '{"cars?":1-4}', recipe: true },
  "tesla-roadster": { summary: "Suction fans and cold-gas jets.", groups: ["body", "wheels", "fans", "thrusters"], recipe: true },
  "falcon-9": { summary: "A two-stage reusable rocket: nine engines on a ring, landing legs and grid fins repeated radially.", groups: ["first-stage", "interstage", "second-stage", "fairing", "engines", "legs", "grid-fins", "exhaust"], params: '{"legs?":3-6}', recipe: true },
  surface: { summary: "A 3D surface z = f(x, y) from a formula, colour-ramped by height, with labelled axes. Sliders can drive variables in the formula.", groups: ["surface", "x", "y", "f(x, y)"], params: '{"expr":"sin(sqrt(x^2+y^2))*1.6","range":5,"colormap?":"viridis|heat|cool","axes?":["x","y","f(x, y)"]}' },
  curve: { summary: "A spline tube from control points or a parametric formula x(t), y(t), z(t), drawn in by a moving glowing point.", groups: ["curve", "head"], params: '{"points?":[[x,y,z]...] or "x":"cos(t)*2","y":"t/3","z":"sin(t)*2","t?":[0,12.5],"color?":"#hex"}' },
  scatter: { summary: "A 3D point cloud in clusters (embeddings, PCA, latent space) with labelled axes; seeded Gaussian noise.", groups: ["cluster-1", "cluster-2", "cluster-3"], params: '{"clusters?":[{"label","center":[x,y,z],"spread":0.6,"count":70,"color":"#hex"}],"axes?":["PC1","PC2","PC3"],"seed?":3}' },
  "loss-landscape": { summary: "Gradient descent in 3D: a loss surface, the optimizer rolling down it along the descent path. A learning-rate slider re-runs it.", groups: ["surface", "path", "optimizer"], params: '{"expr?":"0.16*(x^2+y^2)+sin(1.4*x)*cos(1.4*y)*0.9","start?":[-3.6,3.2],"steps?":90}' },
  "neural-net": { summary: "A feed-forward network: layers of glowing neurons, weights, and signal pulses flowing forward.", groups: ["layer-0", "layer-1", "layer-2", "layer-3", "weights", "signals"], params: '{"layers?":[3,5,4,2]}' },
  projectile: { summary: "Projectile motion with sliders for angle, speed and gravity; velocity arrow, apex, range and a live readout.", groups: ["trajectory", "velocity", "ball", "apex", "range"], params: '{"angle?":45,"speed?":9,"gravity?":9.81}' },
  pendulum: { summary: "A simple pendulum integrated with RK4: sliders for length, gravity and damping; period readout; fading trail.", groups: ["pivot", "rod", "bob"], params: '{"length?":2,"gravity?":9.81,"damping?":0.04}' },
  person: { summary: "A person (1.75 m) whose limbs meet at their joints; walk:true swings arms and legs.", groups: ["body", "head", "arms", "legs"], params: '{"walk?":false,"color?":"#6a9bcc"}', recipe: true },
  bicycle: { summary: "A bicycle: spoked wheels spinning on axles, tube frame, fork, saddle, bars, cranks and pedals turning at the bottom bracket.", groups: ["wheels", "spokes", "frame", "fork", "seat", "bars", "drive"], recipe: true },
  collision: { summary: "Head-on car collision (1D momentum): sliders for masses, speeds and restitution; HUD shows momentum and kinetic energy before and after.", groups: ["road", "car-a", "car-b", "impact"], params: '{"m1?":1200,"m2?":1800,"v1?":14,"v2?":-8,"restitution?":0.25}' },
  heart: { summary: "Anatomical heart: one muscle in four chambers (grooves between them), aortic arch with its branches, pulmonary trunk and arteries, venae cavae, pulmonary veins, coronaries in the grooves; a real lub-dub beat (atria then ventricles) and glowing blood that travels the circuit.", groups: ["left-ventricle", "right-ventricle", "atria", "aorta", "pulmonary", "pulmonary-veins", "venae-cavae", "coronary", "blood"], recipe: true },
  car: { summary: "A car with body, cabin, glass, bumpers, lights and four spinning wheels.", groups: ["body", "cabin", "windows", "bumpers", "lights", "wheels"], recipe: true },
  house: { summary: "A house with walls, pitched roof, door, windows, chimney and rising smoke.", groups: ["walls", "roof", "door", "windows", "chimney"], recipe: true },
  tree: { summary: "A tree: trunk and foliage (pine by default; params {kind:\"oak\"} for a broadleaf with roots).", groups: ["trunk", "foliage"], params: '{"kind?":"pine|oak"}', recipe: true },
  chair: { summary: "A wooden chair with cushion, four legs and a slatted backrest.", groups: ["seat", "legs", "back"], recipe: true },
  robot: { summary: "A friendly robot with torso, head, glowing eyes, antenna, arms and legs.", groups: ["torso", "head", "eyes", "antenna", "arms", "legs"], recipe: true },
  airplane: { summary: "An airliner with fuselage, cockpit, swept wings, engines, tail and a row of windows.", groups: ["fuselage", "cockpit", "wings", "engines", "tail", "windows"], recipe: true },
  molecule: { summary: "Exact ball-and-stick molecule (VSEPR, lone pairs, multiple bonds): by name (h2o nh3 ch4 co2 bf3 pcl5 sf6 sf4 clf3 xef4 so2 ethene ethyne benzene), centre+around+lonePairs, or atoms (Å).", groups: ["bonds", "lone-pairs"], params: '{"name?","center?","around?":[],"lonePairs?","atoms?":[{"el","pos"}],"bonds?":[[i,j,order]]}', recipe: true },
  "bullet-train": { summary: "High-speed electric train: streamlined nose, cars, bogies with wheels, pantograph under the overhead line, rails. Animate car-1.", groups: ["cars", "nose", "cab", "pantograph", "bogies", "wheels", "overhead-line", "track"], params: '{"cars?":1-4}', recipe: true },
  "human-arm": { summary: "Human arm: humerus, ulna and radius hinged at the elbow, biceps and triceps as live muscles that shorten and bulge as it flexes.", groups: ["bones", "joints", "muscles", "hand"], recipe: true },
  "jet-engine": { summary: "A turbofan jet engine cut open on one shaft: fan, compressor stages, combustor ring with fuel injectors, turbine stages, nozzle and tail cone, with cold bypass air and hot core air flowing through.", groups: ["nacelle", "fan", "compressor", "combustor", "turbine", "shaft", "casing", "nozzle", "airflow"], params: '{"stages?":3-6,"blades?":12-24}', recipe: true },
  "fighter-jet": { summary: "Fighter jet rigged on its airframe (animate it): wings, tails, intakes, canopy, nozzles + afterburner; ailerons, flaps, rudders hinged.", groups: ["fuselage", "canopy", "intakes", "wings", "ailerons", "flaps", "stabilators", "fins", "rudders", "nozzles", "afterburner"], params: '{"engines?":1|2,"wing?":"delta"|"swept","gear?":false}', recipe: true },
  mitochondria: { summary: "A mitochondrion: living outer membrane, folded cristae, ATP synthase lollipops in a row, matrix, mtDNA loop and ATP packets.", groups: ["outer-membrane", "matrix", "cristae", "atp-synthase", "mtdna", "atp"], recipe: true },
  neuron: { summary: "A neuron: soma with branching dendrites, a long axon wrapped in myelin sheaths, terminals and a travelling signal.", groups: ["soma", "dendrites", "axon", "myelin", "terminals", "signal"], recipe: true },
  brain: { summary: "A human brain: two ridged hemispheres, cerebellum, brainstem, with colour-coded lobe markers (frontal, parietal, temporal, occipital).", groups: ["hemispheres", "cerebellum", "brainstem", "frontal", "parietal", "occipital", "temporal"], recipe: true },
  system: { summary: "A system-design diagram in 3D: components as labelled blocks, links, and data packets flowing along them.", groups: ["<node ids>", "links", "packets"], params: '{"nodes":[{"id","label","kind":"client|api|service|db|cache|queue|cdn|lb","layer":0}],"edges":[["from","to"]]}' },
};

const ASSET_ALIASES: Record<string, string> = {
  spaceship: "rocket", spacecraft: "rocket", "space-shuttle": "rocket", shuttle: "rocket", missile: "rocket", rocketship: "rocket", launch: "rocket",
  earth: "planet", moon: "planet", mars: "planet", world: "planet", globe: "planet",
  sun: "solar-system", galaxy: "solar-system", orbits: "solar-system", "solar": "solar-system", planets: "solar-system",
  electron: "atom", nucleus: "atom", proton: "atom",
  gear: "gear-train", gears: "gear-train", cog: "gear-train", cogs: "gear-train", mechanism: "gear-train", transmission: "gear-train",
  helix: "dna", "double-helix": "dna", genome: "dna", gene: "dna",
  roadster: "tesla-roadster", "tesla-car": "tesla-roadster", "new-roadster": "tesla-roadster", "electric-supercar": "tesla-roadster",
  spacex: "falcon-9", falcon: "falcon-9", falcon9: "falcon-9", "falcon-heavy": "falcon-9", booster: "falcon-9", "reusable-rocket": "falcon-9",
  turbofan: "jet-engine", turbojet: "jet-engine", "jet-turbine": "jet-engine", "gas-turbine": "jet-engine", "aircraft-engine": "jet-engine", "aero-engine": "jet-engine", "jet-engines": "jet-engine", "airliner-engine": "jet-engine", "turbofan-engine": "jet-engine",
  fan: "propeller", turbine: "propeller", rotor: "propeller", helicopter: "propeller", windmill: "propeller", "wind-turbine": "propeller", airscrew: "propeller",
  locomotive: "train", railway: "train", railroad: "train", tram: "train", subway: "train", "steam-engine": "train",
  mitochondrion: "mitochondria", powerhouse: "mitochondria", "cell-organelle": "mitochondria", organelle: "mitochondria",
  neurone: "neuron", "nerve-cell": "neuron", synapse: "neuron", axon: "neuron", "brain-cell": "neuron",
  cerebrum: "brain", "human-brain": "brain", cortex: "brain", cerebellum: "brain",
  "gradient-descent": "loss-landscape", optimizer: "loss-landscape", optimiser: "loss-landscape", loss: "loss-landscape", "loss-surface": "loss-landscape", backprop: "loss-landscape",
  function: "surface", plot: "surface", "3d-plot": "surface", graph3d: "surface", "surface-plot": "surface", paraboloid: "surface", "saddle": "surface", "wave": "surface",
  embedding: "scatter", embeddings: "scatter", "latent-space": "scatter", clusters: "scatter", pca: "scatter", tsne: "scatter", "point-cloud": "scatter", "scatter-plot": "scatter", "feature-space": "scatter",
  "neural-network": "neural-net", "deep-learning": "neural-net", mlp: "neural-net", perceptron: "neural-net", "neural": "neural-net",
  ballistics: "projectile", trajectory: "projectile", "projectile-motion": "projectile", cannon: "projectile", parabola: "projectile",
  human: "person", man: "person", woman: "person", people: "person", figure: "person", pedestrian: "person", walker: "person",
  bike: "bicycle", cycle: "bicycle", "push-bike": "bicycle", "road-bike": "bicycle", "mountain-bike": "bicycle",
  crash: "collision", "car-crash": "collision", "car-collision": "collision", momentum: "collision", "conservation-of-momentum": "collision", impact: "collision", elastic: "collision",
  cardiac: "heart", "human-heart": "heart", ventricle: "heart", atrium: "heart", aorta: "heart",
  swing: "pendulum", oscillation: "pendulum", "simple-pendulum": "pendulum",
  spline: "curve", parametric: "curve", "space-curve": "curve",
  automobile: "car", vehicle: "car", sedan: "car", coupe: "car", truck: "car", auto: "car", "sports-car": "car",
  home: "house", cottage: "house", cabin: "house", building: "house", villa: "house", bungalow: "house",
  pine: "tree", oak: "tree", forest: "tree", plant: "tree", christmas: "tree", "pine-tree": "tree",
  stool: "chair", seat: "chair", armchair: "chair", furniture: "chair",
  android: "robot", bot: "robot", mech: "robot", droid: "robot", cyborg: "robot",
  arm: "human-arm", "human-arm": "human-arm", elbow: "human-arm", biceps: "human-arm", triceps: "human-arm", forearm: "human-arm", "upper-limb": "human-arm", "arm-muscles": "human-arm", "bullet-train": "bullet-train", shinkansen: "bullet-train", "high-speed-train": "bullet-train", "electric-train": "bullet-train", "vande-bharat": "bullet-train", tgv: "bullet-train", "ice-train": "bullet-train", emu: "bullet-train", "electric-locomotive": "bullet-train", metro: "bullet-train", molecule: "molecule", molecules: "molecule", vsepr: "molecule", "ball-and-stick": "molecule", "covalent-molecule": "molecule", "molecular-geometry": "molecule", plane: "airplane", jet: "fighter-jet", fighter: "fighter-jet", "fighter-jet": "fighter-jet", "jet-fighter": "fighter-jet", "fighter-plane": "fighter-jet", "fighter-aircraft": "fighter-jet", "f-16": "fighter-jet", f16: "fighter-jet", "f-22": "fighter-jet", f22: "fighter-jet", "f-35": "fighter-jet", f35: "fighter-jet", rafale: "fighter-jet", tejas: "fighter-jet", "su-30": "fighter-jet", mig: "fighter-jet", "military-jet": "fighter-jet", "combat-aircraft": "fighter-jet", aircraft: "airplane", airliner: "airplane", aeroplane: "airplane", boeing: "airplane", airbus: "airplane",
  architecture: "system", "system-design": "system", diagram: "system", network: "system", graph: "system", infrastructure: "system", pipeline: "system", topology: "system",
};

const slug = (v: unknown, fallback = ""): string => {
  const s = String(v ?? "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return s || fallback;
};
const num = (v: unknown, lo: number, hi: number, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const text = (v: unknown, max: number): string => String(v ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max);
const vec3 = (v: unknown): [number, number, number] | undefined =>
  Array.isArray(v) && v.length >= 3 ? [num(v[0], -200, 200, 0), num(v[1], -200, 200, 0), num(v[2], -200, 200, 0)] : undefined;
// Angles are not positions: any number of degrees is a valid orientation. Static angles wrap into (-180, 180] (the same orientation),
// keyframe angles keep multi-turn values (0 -> 720 is two turns) up to 20 turns. Clamping them like positions bent every part past 200.
const wrapDeg = (v: unknown): number => { const n = typeof v === "number" && Number.isFinite(v) ? v : 0; const w = ((n % 360) + 360) % 360; return Math.round((w > 180 ? w - 360 : w) * 1e6) / 1e6; };
const angles3 = (v: unknown): [number, number, number] | undefined => (Array.isArray(v) && v.length >= 3 ? [wrapDeg(v[0]), wrapDeg(v[1]), wrapDeg(v[2])] : undefined);
const turns3 = (v: unknown): [number, number, number] | undefined => (Array.isArray(v) && v.length >= 3 ? [num(v[0], -7200, 7200, 0), num(v[1], -7200, 7200, 0), num(v[2], -7200, 7200, 0)] : undefined);
const hex = (v: unknown): string | undefined => (typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v.trim()) ? v.trim() : undefined);
const pick = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : undefined);

const EXPR = /^[0-9a-zA-Z_+\-*/^%().,\s]+$/;
const expr = (v: unknown, fallback?: string): string | undefined => (typeof v === "string" && v.length <= 160 && EXPR.test(v) ? v.trim() : fallback);

function normalizeVars(input: unknown): Scene3DVar[] {
  return (Array.isArray(input) ? input : [])
    .slice(0, 4)
    .map((v): Scene3DVar | null => {
      if (!v || typeof v !== "object") return null;
      const o = v as Record<string, unknown>;
      const name = String(o.name ?? "");
      if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,15}$/.test(name)) return null;
      const min = num(o.min, -1000, 1000, 0), max = Math.max(min + 0.001, num(o.max, -1000, 1000, 1));
      const out: Scene3DVar = { name, min, max, value: num(o.value, min, max, min) };
      if (o.label) out.label = text(o.label, 24);
      if (o.step !== undefined) out.step = num(o.step, 0.0001, 100, (max - min) / 100);
      return out;
    })
    .filter((v): v is Scene3DVar => v !== null);
}

/** The catalogue id an explicit "asset" value names: the id itself or one of its listed aliases. Nothing else is guessed. */
export function predictAsset(name: unknown): string | undefined {
  const key = slug(name);
  if (!key) return undefined;
  return SCENE3D_ASSETS[key] ? key : ASSET_ALIASES[key];
}

export interface Scene3DAnim {
  type: (typeof SCENE3D_ANIMS)[number];
  /** spin / swing: "self" (the part's own main axis: a wheel on its axle), "x" | "y" | "z" | "-x"... (world), or a vector. */
  axis?: string | [number, number, number];
  /** Frame for the axis at bind time. Pivots stay in parent coordinates. */
  axisSpace?: "local" | "parent" | "world";
  /** Computed: the world unit axis the renderer turns about. */
  axisVec?: [number, number, number];
  /** Computed: this motion was inherited from the parent (children of a spinning wheel turn with it). */
  inherited?: boolean;
  speed?: number;
  /** Spin a wheel about +Z from signed X displacement in a straight rolling assembly. */
  rollRadius?: number;
  amp?: number;
  radius?: number;
  phase?: number;
  /** `travel`: start and end points of the path. */
  from?: [number, number, number];
  to?: [number, number, number];
  /** `travel` along a smooth curve through these points (2 to 32), instead of a straight from/to line: blood through a heart, packets along a cable. */
  path?: Array<[number, number, number]>;
  /** `spin` about an axis through this point instead of the part's own centre (propeller hub, wheel axle). */
  pivot?: [number, number, number];
  /** `swing` (degrees) / `slide` (units): the centre of the motion, so a door rigged with range [0, 80] swings between closed and open. */
  bias?: number;
  /** `orbit` about axisVec through this point (a moon round its planet). Computed by the rig. */
  center?: [number, number, number];
}

export interface Scene3DPart {
  id: string;
  group?: string;
  /** Named ownership path such as train/engine. Inherited through parent links. */
  entity?: string;
  label?: string;
  type: Scene3DPrim;
  size?: number[];
  /** lathe/extrude: [x, y] pairs; tube: [x, y, z] points of the spline. */
  points?: number[][];
  depth?: number;
  closed?: boolean;
  /** arrow: its direction and length as a vector. */
  dir?: [number, number, number];
  /** Seeded noise displacement for organic surfaces; `ridge` makes folds (gyri). */
  noise?: { amp: number; freq: number; seed: number; ridge?: boolean };
  /** Box edge rounding, 0 (sharp) to 1 (very soft). Default 0.14: nothing real has razor edges. */
  bevel?: number;
  /**
   * type "sdf": a solid described by a graph of primitives, booleans, blends and modifiers (see docs/three.md, "Modelling").
   * Meshed in the browser with Surface Nets, so booleans, hollowing, blobs, rounding and twisting are exact and smooth.
   */
  sdf?: Record<string, unknown>;
  /** sdf mesh resolution (cells along the longest side), 12 to 110. Default 48. */
  res?: number;
  /** sdf: Taubin smoothing passes, 0 to 12. Default 1. */
  smooth?: number;
  /** sdf: half-size of the search box for the shape, default 3. */
  extent?: number;
  /**
   * Hierarchy: the id of a parent part. `pos` and `rot` are then relative to the parent (its local frame), composed deterministically,
   * and ops that copy a parent copy its whole subtree. Explode opens the model layer by layer along this tree.
   */
  parent?: string;
  /** Depth in the hierarchy (0 = root); computed. */
  level?: number;
  /** One short sentence a beginner needs: what this part is or does (shown when its numbered label is clicked). */
  desc?: string;
  mate?: Mate;
  /** Authoring (resolved into pos/quat/size, see anchors.ts): place at another part's anchor, "@id.end" or { at, offset }. */
  at?: string | { at: string; offset?: [number, number, number] };
  /** Authoring: a bar from A to B (points or anchor references): centre, direction and length are computed. */
  span?: Array<[number, number, number] | string | { at: string; offset?: [number, number, number] }>;
  /** Authoring: point the part's main axis this way ("x" | "-y" | [x,y,z]) instead of using Euler angles. */
  axis?: string | [number, number, number];
  /** Authoring: twist about the main axis, degrees. */
  roll?: number;
  /** Authoring: the anim pivot as an anchor reference. */
  pivotAt?: string | { at: string; offset?: [number, number, number] };
  /** Pivot offset in the part's own geometry coordinates, used for keyframed and procedural motion. */
  pivotLocal?: [number, number, number];
  /** false: placed at another part's anchor but NOT attached to it (does not follow it). Default: a part placed with "@id" is that part's child. */
  attach?: boolean;
  /** false: never draw this part as see-through glass, even when it encloses labelled parts (a solid housing on purpose). */
  seeThrough?: boolean;
  /** Ribbon only: the up direction at the start of the path (default world up). */
  up?: [number, number, number];
  /** loft: cross-sections along +x, [x, width, height, centreY?, square 0-1?] (square 0 round, 1 boxy; width 0 closes to a point). */
  stations?: number[][];
  /** Loft through measured half-sections: [[x, [[halfWidth, y], ...]], ...] bottom centre to top centre, mirrored across z. */
  sections?: Array<[number, number[][]]>;
  /** Section loft: only these strips [j0, j1, x0?, x1?] (one material per band: paint, glass, trim). */
  bands?: number[][];
  /** Section loft: wheel arches the lower side rises over. */
  arches?: Array<{ x: number; y: number; r: number }>;
  /** Section loft: close both ends. */
  caps?: boolean;
  /** Section loft: crease angle in degrees (sharper edges below it stay smooth). */
  crease?: number;
  /** Section loft: the first `mono` points stay monotone up the lower side. */
  mono?: number;
  /** Section loft: resampled stations along x. */
  steps?: number;
  /** proc: a generator (JS function body) given the geometry kit K; returns a mesh, a list of meshes or OBJ text. Runs in the sandboxed frame. */
  code?: string;
  /** obj: Wavefront OBJ text ("v x y z", "f a b c"). */
  obj?: string;
  /** tube: a path written through anchors on other parts; resolved to world points when the scene is placed. */
  pointRefs?: unknown[];
  /** tube: how far the middle of a hanging rope or cable droops. */
  sag?: number;
  /**
   * A live link between two anchors on two (usually moving) parts: a muscle from origin to insertion, a connecting rod from crank pin to
   * piston, a rope between moving things. Authored as ["@a.anchor", "@b.anchor"]; resolved to points in each part's own frame, and the
   * engine re-solves this part's position, direction and length every frame. "bulge": keep its volume (thicker when it shortens).
   */
  link?: { a: { id: string; local: [number, number, number] }; b: { id: string; local: [number, number, number] }; bulge?: boolean } | unknown[];
  /** polymesh: the points of a custom mesh, and its faces as point indices (triangles or quads). */
  generator?: Shape;
  vertices?: number[][];
  faces?: number[][];
  /** extrude: openings cut through the outline (each a polygon). */
  holes?: number[][][];
  /** extrude: the outline as an SVG path ("M0 0 L2 0 A1 1 0 0 1 2 2 Z"); several closed subpaths, inner ones become holes. */
  svg?: string;
  /**
   * What the part IS, so tools never have to guess from its name. Two roles change how a part behaves: "enclosure" (a casing or housing,
   * drawn see-through so its contents show) and "ground" (fixed: never rigged, moved or exploded). "blade", "vessel", "duct", "wheel" and
   * "shaft" are descriptions for tools and reviewers: no role ever changes a part's geometry or placement.
   */
  role?: (typeof SCENE3D_ROLES)[number];
  /**
   * Polygon-mesh edits on a box or cylinder (type "mesh" once applied): [{op:"loopcut",axis,at,count}, {op:"bevel",edges:{between:["top","front"]},width,segments},
   * {op:"subdivide",levels,crease:{...},sharpness}, {op:"extrude",faces:{tag:"top"},distance,scale}, {op:"inset",faces,amount}]. Faces carry names that survive every
   * edit (top, bottom, front, back, left, right, side, bevel:a|b, extrude:a), so "the top-front edge" is addressable. Wins over `modifiers`.
   */
  edit?: Array<Record<string, unknown>>;
  /** The primitive an SDF or mesh part was made from (kept so its modifiers or edits can be changed later). */
  base?: { type: Scene3DPrim; size?: number[]; bevel?: number };
  /** Any primitive part can be reshaped: { mod: "shell"|"round"|"twist"|"bend"|"taper"|"displace"|"mirror"|"repeat"|"polar"|"offset", ... }, applied in order. */
  modifiers?: Array<Record<string, unknown>>;
  pos?: [number, number, number];
  rot?: [number, number, number];
  /** Orientation as a unit quaternion [x,y,z,w]; produced by ops, overrides `rot`. */
  quat?: [number, number, number, number];
  scale?: number | [number, number, number];
  material?: string;
  color?: string;
  shader?: string;
  from?: number;
  to?: number;
  speed?: number;
  phase?: number;
  anim?: Scene3DAnim;
}

export interface Scene3DMaterialDef {
  color?: string;
  metalness?: number;
  roughness?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  opacity?: number;
  ior?: number;
  emissive?: number;
  sheen?: number;
}

export interface Scene3DVar {
  name: string;
  label?: string;
  min: number;
  max: number;
  value: number;
  step?: number;
}

export interface Scene3DStep {
  title?: string;
  text: string;
  /** LaTeX shown in the formula overlay during this step. */
  formula?: string;
  focus?: string[];
  highlight?: string[];
  /** Reveal or hide parts/groups at this step (timeline keyframes). */
  show?: string[];
  hide?: string[];
  /** Move variables (slider values) at this step. */
  vars?: Record<string, number>;
  /** An absolute camera keyframe (scene units, y up). Overrides focus. */
  camera?: { pos: [number, number, number]; target?: [number, number, number] };
  explode?: number;
  view?: (typeof SCENE3D_VIEWS)[number];
  ms?: number;
  /** With a `timeline`: the time (seconds) this step starts at. The story then drives the animation and its slider scrubs it. */
  at?: number;
}

export type Scene3DEase = "linear" | "in" | "out" | "inout" | "step";
export interface Scene3DKey {
  t: number;
  /** Length factor along the part's own main axis with its start end fixed (a spring compressing, a rope paying out, a muscle contracting). */
  stretch?: number;
  /** Path tracks: how far along the path (0 = start, 1 = end). Ease between keys shapes the speed. */
  along?: number;
  /** offset from the rest position (metres) */
  pos?: [number, number, number];
  /** rotation offset about the target's centre (degrees, x y z) */
  rot?: [number, number, number];
  scale?: number;
  opacity?: number;
  color?: string;
  /** camera keys only: where the camera looks */
  lookAt?: [number, number, number];
  /** easing INTO this key from the previous one. Default inout. */
  ease?: Scene3DEase;
}
export interface Scene3DTrack {
  /** a group, a part (with its children), or "camera" | "sky" | "stars" | "ground" | "clouds" */
  target: string;
  /** For an exact part target, interpret rotation offsets in that part's bind axes. */
  rotationSpace?: "local";
  scope?: "part" | "group" | "entity";
  keys?: Scene3DKey[];
  /** camera only: follow a moving group / part (the viewer can still orbit) */
  follow?: string;
  /** camera only: where the camera sits relative to what it follows, at the start */
  offset?: [number, number, number];
  /**
   * Move the target along a path instead of by offsets: points and arcs (see `expandPath`), or "@id" to ride on a ribbon part. Keys
   * then give `along` (0..1). The target's centre follows the path; it faces along it (its `forward` axis on the tangent, its up carried
   * round curves, so a car on a half-pipe keeps its wheels on the surface even upside down). `rot` keys add a local turn (a roll).
   */
  path?: number[][] | string;
  /** Distance from the path along its up (a car's wheels-to-centre height when riding a ribbon). */
  ride?: number;
  /** Which local axis of the target points along the path. Default "x". */
  forward?: "x" | "-x" | "y" | "-y" | "z" | "-z";
  /** "path" (default): face along the path. "none": keep the rest orientation (only `rot` keys turn it). */
  face?: "path" | "none";
  /** Stop facing along the path after this fraction (it lets go: from here only `rot` keys turn it). Default 1. */
  faceUntil?: number;
}
export interface Scene3DTimeline {
  duration: number;
  loop?: boolean;
  tracks: Scene3DTrack[];
}
export interface Scene3DEnvironment {
  /** sky colour (a dome around the scene); animate it with a "sky" track */
  sky?: string;
  /** a ground disc at the model's base: true or a colour */
  ground?: boolean | string;
  stars?: boolean;
  clouds?: boolean;
}

export interface Scene3DSpec {
  /** The model's own build graph (root, joints, symmetry, repeats, what moves), kept so the reviewer can hold the scene to it. */
  plan?: unknown;
  asset?: string;
  params?: Record<string, unknown>;
  parts?: Scene3DPart[];
  /** What moves and how, in joint words (turn, swing, slide, orbit, pulse, follow): see rig.ts. Kept so edits and reviews can read it. */
  rig?: RigEntry[];
  title?: string;
  view?: (typeof SCENE3D_VIEWS)[number];
  height: number;
  /** `all`: a label per group. `callout`: two tidy columns with leader lines pointing at each part. */
  labels?: "all" | "callout";
  /** A LaTeX formula shown (typeset) in the scene's corner. Steps can change it. */
  formula?: string;
  /** Material quality: polygon budget scale. */
  quality?: "low" | "medium" | "high";
  /** Your own materials as JSON; reference them by name from parts. */
  materials?: Record<string, Scene3DMaterialDef>;
  /** Camera: `perspective` (default; depth, for objects) or `orthographic` (no foreshortening: true lengths and angles, for mechanisms, diagrams, plans). */
  camera?: "perspective" | "orthographic";
  /** Look: `toon` (default: banded light and a dark outline, coloured on highlight) or `realistic` (physically based, studio environment). */
  look?: "toon" | "realistic";
  /** Backend: `auto` (default; WebGL2 by default, WebGPU on request with a fallback), `webgl`, or `webgpu`. */
  renderer?: "auto" | "webgl" | "webgpu";
  /** Sliders bound to variables used in formulas and physics. */
  vars?: Scene3DVar[];
  autoRotate?: boolean;
  /** The catalogue model this scene was built from (provenance; tested and deterministic, so review loops leave it alone). */
  recipe?: string;
  floor?: boolean;
  /**
   * The authoring graph: the parts as written plus the ordered ops (radial, mirror, subtract, smooth-union...) that expand them into `parts`.
   * Present when ops were used. Editing (`applyScenePatch`) works on this graph, so changing "count 3 to 5" or deleting a node
   * re-expands everything consistently. The renderer ignores it.
   */
  graph?: { parts: Scene3DPart[]; ops: Array<Record<string, unknown>>; world?: boolean };
  /**
   * An empty scene that is being built live (parts arrive while the model is still writing). The viewer starts empty and the final scene replaces it.
   * Only the stream produces this; a finished scene never has it.
   */
  live?: boolean;
  /** Keep animating without waiting for interaction (spinning machines, orbits). */
  always?: boolean;
  steps?: Scene3DStep[];
  /** Keyframe animation: tweened tracks for parts, groups, the camera and the environment (a launch, an assembly, a cycle). */
  timeline?: Scene3DTimeline;
  drivers?: ResolvedDriver[];
  /** Surroundings: sky, ground, stars, clouds. */
  environment?: Scene3DEnvironment;
}

/** Deep-copy JSON-safe data with limits (depth, array and string length): ops are free-form, so they are rebuilt, never trusted. */
export function cleanJson(v: unknown, depth: number): unknown {
  if (depth > 4) return undefined;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return v.slice(0, 80);
  if (Array.isArray(v)) return v.slice(0, 24).map((x) => cleanJson(x, depth + 1)).filter((x) => x !== undefined);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>).slice(0, 24)) {
      const c = cleanJson(x, depth + 1);
      if (c !== undefined && /^[A-Za-z][\w-]{0,24}$/.test(k)) out[k] = c;
    }
    return out;
  }
  return undefined;
}

function normalizeAnim(a: unknown): Scene3DAnim | undefined {
  if (!a || typeof a !== "object") return undefined;
  const o = a as Record<string, unknown>;
  const type = pick(o.type, SCENE3D_ANIMS);
  if (!type) return undefined;
  const rawAxis = typeof o.axis === "string" ? o.axis.trim().toLowerCase() : o.axis;
  const axis = rawAxis === "self" || (typeof rawAxis==="string" && parseAxis(rawAxis)) ? rawAxis :
    Array.isArray(rawAxis) && rawAxis.length===3 && rawAxis.every(Number.isFinite) && parseAxis(rawAxis) ? rawAxis.slice() as [number,number,number] : undefined;
  if (o.axis !== undefined && axis === undefined && (type === "spin" || type === "swing" || type === "slide")) {
    noteRepair({kind:"lost",message:"Rotation needs self, a signed axis, or a finite nonzero 3-vector."});
    return undefined;
  }
  // beat: a heartbeat (speed = beats per second, amp = how far it squeezes, phase = a fraction of one beat)
  const anim: Scene3DAnim = { type, ...(axis !== undefined ? { axis } : {}), speed: num(o.speed, -20, 20, type === "swing" ? 1.5 : type === "beat" ? 1.2 : 0.6), amp: num(o.amp, 0, type === "swing" ? 180 : 20, type === "swing" ? 30 : type === "beat" ? 0.06 : 0.1), radius: num(o.radius, 0, 60, 2), phase: num(o.phase, -100, 100, 0) } as Scene3DAnim;
  if (o.axisSpace === "local" || o.axisSpace === "parent" || o.axisSpace === "world") anim.axisSpace=o.axisSpace;
  if (o.plane === "xy") (anim as unknown as Record<string, unknown>).plane = "xy";
  if (Array.isArray(o.rot)) { const r = angles3(o.rot); if (r) (anim as unknown as Record<string, unknown>).rot = r; }
  if (o.y !== undefined) (anim as unknown as Record<string, unknown>).y = num(o.y, -60, 60, 0);
  const pivot = vec3(o.pivot);
  if (pivot) anim.pivot = pivot;
  if (typeof o.bias === "number" && Number.isFinite(o.bias) && o.bias !== 0) anim.bias = num(o.bias, -360, 360, 0);
  const center = vec3(o.center);
  if (center && type === "orbit") anim.center = center;
  // computed by normalisation; kept so a resolved scene re-normalises to itself (an inherited spin keeps its parent's axle)
  if (type === "spin" && Number(o.rollRadius)>0) {
    anim.rollRadius = num(o.rollRadius,.01,60,1);
    delete anim.radius;
    delete anim.amp;
    delete anim.speed;
  }
  const axisVec = vec3(o.axisVec);
  if (axisVec && Math.hypot(...axisVec) > 0.5) anim.axisVec = axisVec;
  if (o.inherited === true) anim.inherited = true;
  const from = vec3(o.from), to = vec3(o.to);
  if (from) anim.from = from;
  if (to) anim.to = to;
  if (Array.isArray(o.path)) {
    const path = o.path.slice(0, 32).map((q) => vec3(q)).filter((q): q is [number, number, number] => !!q);
    if (path.length >= 2) anim.path = path;
  }
  return anim;
}

function normalizePart(raw: unknown, index: number, customMaterials: ReadonlySet<string>): Scene3DPart | null {
  const part = buildPart(raw, index, customMaterials);
  if (part) auditPart(raw as Record<string, unknown>, part, customMaterials);
  return part;
}

/** Properties a part may be written with (its canonical keys, plus the input-only spellings the builder reads). */
const PART_INPUT_KEYS: ReadonlySet<string> = new Set<string>(["id", "type", "group", "entity", "label", "desc", "parent", "level", "mate", "at", "span", "axis", "roll", "pivotAt", "pivotLocal", "attach", "seeThrough", "role", "up", "generator", "vertices", "faces", "holes", "svg", "stations", "sections", "bands", "arches", "caps", "crease", "mono", "steps", "code", "obj", "sag", "pointRefs", "link", "bulge", "size", "points", "path", "depth", "closed", "dir", "noise", "bevel", "sdf", "tree", "res", "smooth", "extent", "edit", "base", "modifiers", "pos", "rot", "quat", "scale", "material", "color", "shader", "from", "to", "speed", "phase", "anim"]);
const SCALAR_FIELDS = ["bevel", "roll", "res", "smooth", "extent", "speed", "phase", "depth", "from", "to", "crease", "mono", "steps", "sag"] as const;
const LIST_FIELDS = ["points", "vertices", "holes", "sections", "stations", "bands", "arches"] as const;
const ANIM_INPUT_KEYS: ReadonlySet<string> = new Set(["type", "axis", "axisSpace", "axisVec", "inherited", "speed", "rollRadius", "amp", "radius", "phase", "plane", "rot", "y", "pivot", "bias", "center", "from", "to", "path"]);

/**
 * Nothing a model writes on a part is changed or dropped silently. After a part is built, every property it was written with is checked
 * against what was built: a property that does not exist, a value that is not valid, a number outside its range (and the value used
 * instead), a list cut at its limit, and a setting that does not combine with another one are each reported as "lost", so the author
 * can correct it. Properties already reported by validation (pos, rot, quat, scale, size, axis, at, span, mate) are not repeated.
 */
function auditPart(raw: Record<string, unknown>, out: Scene3DPart, customMaterials: ReadonlySet<string>): void {
  const id = out.id;
  const say = (message: string) => noteRepair({ kind: "lost", id, message: `${id}: ${message}` });
  const shown = (v: unknown) => text(typeof v === "string" ? `"${v}"` : JSON.stringify(v) ?? String(v), 40);
  const built = out as unknown as Record<string, unknown>, base = (out.base ?? {}) as Record<string, unknown>;
  const value = (k: string) => built[k] ?? base[k];
  for (const k of Object.keys(raw)) if (!PART_INPUT_KEYS.has(k)) say(`"${k}" is not a part property, so it was ignored`);
  const choices: Array<[string, string]> = [
    ["material", `a material (${[...SCENE3D_MATERIALS.slice(0, 6), ...customMaterials].join(", ")}...)`],
    ["color", `a colour written "#rrggbb"`],
    ["shader", `a shader (${SCENE3D_SHADERS.join(", ")})`],
    ["role", `a role (${SCENE3D_ROLES.join(", ")})`],
    ["entity", `an entity path like "car/wheel"`],
  ];
  for (const [k, what] of choices) if (raw[k] !== undefined && raw[k] !== null && value(k) === undefined) say(`"${k}": ${shown(raw[k])} is not ${what}, so it was ignored`);
  for (const k of SCALAR_FIELDS) {
    const r = raw[k], v = value(k);
    if (typeof r === "number" && Number.isFinite(r) && typeof v === "number" && Math.abs(v - r) > 1e-6 * Math.max(1, Math.abs(r)) && Math.round(r) !== v) say(`"${k}": ${r} is outside its range, so ${v} was used`);
  }
  if (typeof raw.scale === "number" && typeof out.scale === "number" && out.scale !== raw.scale) say(`"scale": ${raw.scale} is outside 0.01..50, so ${out.scale} was used`);
  for (const k of LIST_FIELDS) {
    const r = raw[k] ?? (k === "points" ? raw.path : undefined), v = value(k);
    if (k === "points" && out.pointRefs) continue;
    if (Array.isArray(r) && r.length && (!Array.isArray(v) || v.length < r.length)) say(`"${k}": ${Array.isArray(v) ? v.length : 0} of ${r.length} entries were kept (over the limit, or entries of the wrong shape)`);
  }
  if (raw.noise && typeof raw.noise === "object" && !out.noise) say(`"noise" does not combine with ${out.type === "mesh" ? "\"edit\"" : "\"modifiers\""}, so it was ignored`);
  if (Array.isArray(raw.edit) && raw.edit.length) {
    const kept = Array.isArray(out.edit) ? out.edit.length : 0;
    if (!kept) say(`"edit" works on a box or a cylinder (this is a ${raw.type === "mesh" ? (base.type as string) : String(raw.type)}) with steps loopcut, bevel, subdivide, extrude or inset, so it was ignored`);
    else if (kept < raw.edit.length) say(`"edit": ${raw.edit.length - kept} of ${raw.edit.length} steps were not valid and were skipped`);
  }
  if (Array.isArray(raw.modifiers) && raw.modifiers.length && !out.modifiers && raw.type !== "sdf") {
    // Say why: an edit stack wins over modifiers, a type with no solid shape takes none, otherwise the list itself was not valid.
    const why = out.type === "mesh" ? `do not combine with "edit" (the edit was used)` : partShape({ ...out, type: raw.type } as Scene3DPart) ? `were not valid (unknown "mod" or values)` : `do not apply to a ${String(raw.type)} (only a box, sphere, cylinder, cone, capsule, torus or pipe takes them)`;
    say(`"modifiers" ${why}, so they were ignored`);
  } else if (Array.isArray(raw.modifiers) && raw.modifiers.length && raw.type !== "sdf") {
    const used = raw.modifiers.slice(0, MAX_MODIFIERS), bad = used.filter((m) => !validModifier(m)).length;
    if (bad) say(`"modifiers": ${bad} of ${used.length} were not valid (unknown "mod" or values) and were skipped`);
    if (raw.modifiers.length > MAX_MODIFIERS) say(`"modifiers": only the first ${MAX_MODIFIERS} of ${raw.modifiers.length} were applied`);
  }
  const a = raw.anim;
  if (a !== undefined && a !== null) {
    if (typeof a !== "object" || Array.isArray(a)) say(`"anim" must be an object like {"type":"spin","axis":"y"}`);
    else {
      const ao = a as Record<string, unknown>, an = (out.anim ?? {}) as unknown as Record<string, unknown>;
      if (!out.anim) say(`"anim": type ${shown(ao.type)} is not one of ${SCENE3D_ANIMS.join(", ")}, so the part does not move`);
      else {
        for (const k of Object.keys(ao)) if (!ANIM_INPUT_KEYS.has(k)) say(`"anim.${k}" is not an anim property, so it was ignored`);
        for (const k of ["speed", "amp", "radius", "phase", "y", "bias"]) { const r = ao[k], v = an[k]; if (typeof r === "number" && Number.isFinite(r) && typeof v === "number" && Math.abs(v - r) > 1e-6 * Math.max(1, Math.abs(r))) say(`"anim.${k}": ${r} is outside its range, so ${v} was used`); }
      }
    }
  }
}

function buildPart(raw: unknown, index: number, customMaterials: ReadonlySet<string>): Scene3DPart | null {
  if (!raw || typeof raw !== "object") { noteRepair({ kind: "lost", message: `part #${index + 1} is not an object and was dropped` }); return null; }
  let p = raw as Record<string, unknown>;
  // A baked part (sdf or mesh) keeps the primitive it came from: re-derive from it, so its modifiers / edits can be changed and re-applied.
  if (p.base && typeof p.base === "object" && (p.type === "sdf" || p.type === "mesh")) {
    const b = p.base as Record<string, unknown>;
    p = { ...p, type: b.type, size: b.size ?? p.size, bevel: b.bevel ?? p.bevel, sdf: undefined };
  }
  const label = typeof p.id === "string" || typeof p.id === "number" ? `"${p.id}"` : `#${index + 1}`;
  const type = pick(p.type, SCENE3D_PRIMS);
  // An unknown shape is never drawn as some other shape: the part is dropped and the author is told the vocabulary.
  if (!type) { noteRepair({ kind: "lost", id: typeof p.id === "string" ? p.id : undefined, message: `part ${label}: ${p.type === undefined ? "no type" : `unknown type "${text(p.type, 24)}"`}; use one of ${SCENE3D_PRIMS.join(", ")}` }); return null; }
  // Only a string or number can name a part: an object would stringify to "[object Object]" and collide with every other one.
  const id = slug(typeof p.id === "string" || typeof p.id === "number" ? p.id : "", `part-${index + 1}`);
  const part: Scene3DPart = { id, type };
  const finite = (v: unknown, n: number, bound = Infinity): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) <= bound);
  const invalid = (message: string) => noteRepair({ kind: "lost", id, message: `${id}: ${message}` });
  // "parent": null or "" is a root. A part that names itself as its parent has no frame to be placed in: like any unresolvable parent,
  // it is not drawn at a guessed place.
  if (p.parent !== undefined && p.parent !== null && p.parent !== "" && (!slug(p.parent) || slug(p.parent) === id)) { invalid(`"parent" must name another part, so it was not placed`); return null; }
  if (p.pos !== undefined && !parseRef(p.pos) && !(p.pos && typeof p.pos === "object" && !Array.isArray(p.pos) && parseRef((p.pos as { at?: unknown }).at)) && !finite(p.pos, 3, 200)) invalid(`"pos" must be [x,y,z] (|v| <= 200) or an anchor like "@base.top"`);
  if (p.rot !== undefined && !finite(p.rot, 3)) invalid(`"rot" must be [x,y,z] degrees`);
  if (p.quat !== undefined && (!finite(p.quat, 4) || Math.hypot(...p.quat) < 1e-9)) invalid(`"quat" must be a non-zero [x,y,z,w]`);
  if (p.scale !== undefined && !(typeof p.scale === "number" && p.scale >= 0.01 && p.scale <= 50) && !(finite(p.scale, 3, 50) && p.scale.every((x) => Math.abs(x) >= 0.01))) invalid(`"scale" must be a number or [x,y,z] with 0.01 <= |v| <= 50`);
  if (p.axis !== undefined && !parseAxis(p.axis)) invalid(`"axis" must be x, y, z, -x, -y, -z or a non-zero [x,y,z]`);
  if (p.at !== undefined && !parseRef(p.at) && !(p.at && typeof p.at === "object" && parseRef((p.at as { at?: unknown }).at))) invalid(`"at" must be an anchor like "@base.top" (a point goes in "pos")`);
  if (p.span !== undefined && (!Array.isArray(p.span) || p.span.length !== 2 || !p.span.every((x) => finite(x, 3, 200) || parseRef(x)))) invalid(`"span" must be two points or anchors`);
  // One placement and one orientation per part. When several are written, a fixed precedence decides (span, mate, at, pos for where it
  // is; span, mate, axis, quat, rot for which way it faces) and the report says which one was used.
  const given = (keys: string[]) => keys.filter((k) => (p as Record<string, unknown>)[k] !== undefined);
  const placed = given(["span", "mate", "at", "pos"]), faced = given(["span", "mate", "axis", "quat", "rot"]);
  if (placed.length > 1) invalid(`give one placement (pos, at, span or mate): "${placed[0]}" is used, ${placed.slice(1).map((k) => `"${k}"`).join(" and ")} ignored`);
  if (faced.length > 1) invalid(`give one orientation (quat, rot, axis, mate or span; "roll" turns about the main axis): "${faced[0]}" is used, ${faced.slice(1).map((k) => `"${k}"`).join(" and ")} ignored`);
  if (p.size !== undefined && (!Array.isArray(p.size) || p.size.length > 4 || !p.size.every((x) => Number.isFinite(x) && x >= 0.001 && x <= 80))) invalid(`"size" must be up to 4 numbers between 0.001 and 80`);
  if (p.mate !== undefined) {
    const m = p.mate as Record<string,unknown> | null;
    const source = typeof m?.source === "string" && parseRef("@a."+m.source);
    const rot = m?.rotation;
    if (!m || typeof m.target !== "string" || !parseRef(m.target) || !source ||
        (m.offset !== undefined && !finite(m.offset,3,200)) ||
        (rot !== undefined && (!finite(rot,4) || !Number.isFinite(Math.hypot(...rot)) || Math.hypot(...rot) < 1e-9))) {
      invalid(`"mate" needs {"target":"@part.anchor","source":"anchor"} with optional "offset":[x,y,z] and "rotation":[x,y,z,w]`);
    } else {
      part.mate = {target:m.target,source:source.anchor};
      if (m.offset) part.mate.offset = vec3(m.offset)!;
      if (Array.isArray(rot)) part.mate.rotation = rot.map(x=>x/Math.hypot(...rot)) as Mate["rotation"];
    }
  }
  if (p.group) part.group = slug(p.group, id);
  if (typeof p.entity === "string" && ENTITY_PATH.test(p.entity)) part.entity = p.entity;
  if (p.label) part.label = text(p.label, 32);
  if (p.desc) part.desc = text(p.desc, 160);
  if (typeof p.parent === "string" || typeof p.parent === "number") { const pa = slug(p.parent); if (pa && pa !== id) part.parent = pa; }
  // `level` is only ever written by normalisation: a part that carries it is already in world space (see `alreadyResolved`).
  if (typeof p.level === "number" && Number.isFinite(p.level)) part.level = Math.max(0, Math.min(MAX_PARTS - 1, Math.round(p.level)));
  if (Array.isArray(p.size)) part.size = p.size.slice(0, 4).map((v) => num(v, 0.001, 80, 1));
  if (type === "pipe") {
    const r = num(part.size?.[0], 0.002, 40, 0.5);
    part.size = [r, num(part.size?.[1], 0.001, r * 0.99, r * 0.75), num(part.size?.[2], 0.01, 60, 1)];
  }
  if (type === "screw") {
    const radius = num(part.size?.[0], 0.01, 8, 0.16);
    const length = num(part.size?.[1], 0.1, 40, 1.2);
    part.size = [radius, length, num(part.size?.[2], length / 48, length, radius * 1.25), num(part.size?.[3], radius * 1.35, radius * 3, radius * 1.8)];
  }
  if (type === "loft") {
    // measured half-sections: [[x, [[halfWidth, y], ...bottom centre -> top centre]], ...], mirrored across z (cars, hulls, fuselages)
    const secs = (Array.isArray(p.sections) ? p.sections : []).slice(0, 48).filter((q): q is unknown[] => Array.isArray(q) && Array.isArray(q[1]) && (q[1] as unknown[]).length >= 2)
      .map((q) => [num(q[0], -200, 200, 0), (q[1] as unknown[]).slice(0, 24).filter((v): v is unknown[] => Array.isArray(v)).map((v) => [num(v[0], 0, 200, 0), num(v[1], -200, 200, 0)])] as [number, number[][]]);
    const st = (Array.isArray(p.stations) ? p.stations : []).slice(0, 64).filter((q): q is unknown[] => Array.isArray(q) && q.length >= 3).map((q) => q.slice(0, 5).map((v, k) => num(v, k === 0 || k === 3 ? -200 : 0, k === 4 ? 1 : 200, k === 4 ? 0.5 : 0)));
    if (secs.length >= 2) {
      const n = Math.min(...secs.map((q) => q[1].length));
      part.sections = secs.map((q) => [q[0], q[1].slice(0, n)] as [number, number[][]]).sort((a, b) => a[0] - b[0]);
      if (Array.isArray(p.bands)) part.bands = (p.bands as unknown[]).slice(0, 32).filter((b): b is unknown[] => Array.isArray(b) && b.length >= 2).map((b) => b.slice(0, 4).map((v, k) => (k < 2 ? Math.round(num(v, 0, 24, 0)) : num(v, -200, 200, 0))));
      if (Array.isArray(p.arches)) part.arches = (p.arches as unknown[]).slice(0, 8).filter((a): a is Record<string, unknown> => !!a && typeof a === "object").map((a) => ({ x: num(a.x, -200, 200, 0), y: num(a.y, -200, 200, 0), r: num(a.r, 0.01, 50, 0.4) }));
      if (p.caps === true) part.caps = true;
      if (p.crease !== undefined) part.crease = num(p.crease, 0, 180, 28);
      if (p.mono !== undefined) part.mono = Math.round(num(p.mono, 1, 24, 24));
      if (p.steps !== undefined && typeof p.steps === "number") part.steps = Math.round(num(p.steps, 2, 240, 90));
    } else if (st.length >= 2) part.stations = st.sort((a, b) => a[0]! - b[0]!);
    else noteRepair({ kind: "lost", id: typeof p.id === "string" ? p.id : undefined, message: `loft "${String(p.id ?? index + 1)}" needs at least 2 stations [x, width, height]` });
  }
  if (Array.isArray(p.link) && (p.link.length === 2 || (p.link.length === 3 && p.link[2] === "bulge"))) part.link = [p.link[0], p.link[1], ...(p.bulge === true || p.link[2] === "bulge" ? ["bulge"] : [])];
  else if (p.link && typeof p.link === "object" && !Array.isArray(p.link) && (p.link as { a?: unknown }).a && (p.link as { b?: unknown }).b) part.link = p.link as Scene3DPart["link"];
  if (type === "proc" && typeof p.code === "string" && p.code.trim()) part.code = p.code.slice(0, 48000);
  if (type === "obj" && typeof p.obj === "string" && p.obj.trim()) part.obj = p.obj.slice(0, 600000);
  // A spur gear: size [radius, thickness, teeth, bore]. Teeth are real (trapezoid profile on the pitch circle), axle along z.
  if (type === "gear") {
    const r = num(part.size?.[0], 0.02, 40, 0.5);
    part.size = [r, num(part.size?.[1], 0.005, 40, r * 0.25), Math.round(num(part.size?.[2], 6, 120, 16)), num(part.size?.[3], 0, r * 0.7, r * 0.18)];
  }
  // A custom mesh, point by point: vertices [[x,y,z]...] and faces of point indices. Invalid faces are dropped (and reported).
  if (type === "polymesh" && p.generator !== undefined) {
    try {
      const params = roundDeep(shapeParameters(p.generator as Shape)) as Shape;
      Object.assign(part, generateShape(params), {generator: params});
    } catch (error) {
      noteRepair({kind: "lost", id, message: error instanceof Error ? error.message : "Invalid shape generator"});
      return null;
    }
  } else if (type === "polymesh") {
    const vs = (Array.isArray(p.vertices) ? p.vertices : []).slice(0, 12000).filter((q): q is unknown[] => Array.isArray(q) && q.length >= 3).map((q) => [num(q[0], -200, 200, 0), num(q[1], -200, 200, 0), num(q[2], -200, 200, 0)]);
    const raw = (Array.isArray(p.faces) ? p.faces : []).slice(0, 24000);
    const fs = raw.filter((f): f is unknown[] => Array.isArray(f) && (f.length === 3 || f.length === 4) && f.every((i) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < vs.length)).map((f) => (f as number[]).slice());
    if (raw.length > fs.length) noteRepair({ kind: "lost", id: typeof p.id === "string" ? p.id : undefined, message: `polymesh "${String(p.id ?? index + 1)}": ${raw.length - fs.length} face(s) referred to points that do not exist and were dropped` });
    if (vs.length >= 3 && fs.length) { part.vertices = vs; part.faces = fs; }
  }
  if (type === "spring") {
    const radius = num(part.size?.[0], 0.01, 24, 0.5);
    const length = num(part.size?.[2], 0.1, 60, 1);
    const turns = num(part.size?.[3], 0.5, 32, 6);
    const wire = num(part.size?.[1], 0.001, Math.min(radius * 0.45, length / turns * 0.43), 0.03);
    part.size = [radius, Math.min(wire, length / turns * 0.43), length, turns];
  }
  // A ribbon is a band swept along a path (ramps, roads, slides, tracks, rivers): size [width, thickness]; its up starts as world up
  // (or `up`) and is carried along the curve, so a band that curls over stays one continuous surface. A track can ride on it.
  if (type === "ribbon") {
    const pts = expandPath(p.points ?? p.path);
    if (pts.length >= 2) part.points = pts;
    const up = vec3(p.up); if (up) part.up = up;
  }
  // a path through anchors on other parts ("@tower.top", {"at":"tower.top","offset":[x,y,z]}): resolved to world points once placed
  if ((type === "tube" || type === "stream") && Array.isArray(p.points) && p.points.some((q) => typeof q === "string" || (q && typeof q === "object" && !Array.isArray(q)))) {
    part.pointRefs = p.points.slice(0, 40).map((q) => (Array.isArray(q) ? q.slice(0, 3).map((v) => num(v, -200, 200, 0)) : q));
  }
  if ((type === "tube" || type === "stream") && Array.isArray(p.points)) {
    part.points = p.points
      .slice(0, 40)
      .filter((q): q is unknown[] => Array.isArray(q) && q.length >= 2)
      .map((q) => [num(q[0], -60, 60, 0), num(q[1], -60, 60, 0), num(q[2], -60, 60, 0)]);
    // a rope, cable or chain hung between two points: "sag" is how far its middle droops (a smooth hanging curve, ends exact)
    const sag = typeof p.sag === "number" && Number.isFinite(p.sag) ? Math.max(0, Math.min(40, p.sag)) : 0;
    if (sag > 0) part.sag = sag;
    if (sag > 0 && part.points.length === 2) {
      const [a, b] = part.points as [number[], number[]];
      part.points = Array.from({ length: 17 }, (_, i) => { const t = i / 16; return [0, 1, 2].map((k) => Math.round((a[k]! + (b[k]! - a[k]!) * t - (k === 1 ? 4 * sag * t * (1 - t) : 0)) * 1e4) / 1e4); });
    }
    if (part.points.length < 2) delete part.points;
    if (p.closed === true) part.closed = true;
  }
  if (p.bevel !== undefined) part.bevel = num(p.bevel, 0, 1, 0.14);
  if (type === "arrow") { const dir = vec3(p.dir); if (dir) part.dir = dir; }
  if (p.noise && typeof p.noise === "object") {
    const n = p.noise as Record<string, unknown>;
    part.noise = { amp: num(n.amp, 0, 3, 0.1), freq: num(n.freq, 0.05, 12, 1.5), seed: Math.round(num(n.seed, 0, 9999, 0)), ...(n.ridge === true ? { ridge: true } : {}) };
  }
  if (type === "extrude") {
    const holes = (Array.isArray(p.holes) ? p.holes : []).slice(0, 24).map((h) => (Array.isArray(h) ? h.slice(0, 120).filter((q): q is unknown[] => Array.isArray(q) && q.length >= 2).map((q) => [num(q[0], -60, 60, 0), num(q[1], -60, 60, 0)]) : [])).filter((h) => h.length >= 3);
    if (holes.length) part.holes = holes;
    if (typeof p.svg === "string" && p.svg.length <= 48000 && /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]+$/.test(p.svg.trim())) part.svg = p.svg.trim();
  }
  if ((type === "lathe" || type === "extrude") && Array.isArray(p.points)) {
    part.points = p.points
      .slice(0, type === "lathe" ? 40 : 80)
      .filter((q): q is unknown[] => Array.isArray(q) && q.length >= 2)
      .map((q) => [num(q[0], -60, 60, 0), num(q[1], -60, 60, 0)]);
    if (part.points.length < 2) delete part.points;
  }
  if (type === "sdf") {
    const why: string[] = [], who = typeof p.id === "string" ? `"${p.id}"` : `#${index + 1}`, id = typeof p.id === "string" ? p.id : undefined;
    const tree = sanitizeSdf(p.sdf ?? p.tree, undefined, 0, why);
    if (!tree) { noteRepair({ kind: "lost", id, message: `part ${who}: its sdf tree is not valid, so it was dropped${why.length ? ` (${why.slice(0, 4).join("; ")})` : ""}` }); return null; }
    for (const w of why) noteRepair({ kind: "lost", id, message: `part ${who}: sdf ${w}` });
    part.sdf = tree;
  }
  if (p.res !== undefined) part.res = Math.round(num(p.res, 12, 110, 48));
  if (p.smooth !== undefined) part.smooth = Math.round(num(p.smooth, 0, 12, 1));
  if (p.extent !== undefined) part.extent = num(p.extent, 0.2, 40, 3);
  if (p.speed !== undefined) part.speed = num(p.speed, -20, 20, 2.4);
  if (p.phase !== undefined) part.phase = num(p.phase, -100, 100, 0);
  if (p.depth !== undefined) part.depth = num(p.depth, 0.01, 40, 0.5);
  const pos = vec3(p.pos); if (pos) part.pos = pos;
  // Attachments (anchors.ts): kept as authoring data and resolved into pos / quat / size for the whole scene at once.
  const refOf = (v: unknown) => (parseRef(v) ? (typeof v === "string" ? v.trim().slice(0, 60) : { at: String((v as { at: string }).at).slice(0, 60), ...(vec3((v as { offset?: unknown }).offset) ? { offset: vec3((v as { offset?: unknown }).offset)! } : {}) }) : undefined);
  if (!pos) { const r = refOf(p.pos); if (r) part.at = r; }
  if (p.at !== undefined && !part.at) { const r = refOf(p.at); if (r) part.at = r; }
  if (Array.isArray(p.span) && p.span.length === 2) {
    const ends = p.span.map((e) => vec3(e) ?? refOf(e));
    if (ends.every(Boolean)) part.span = ends as Scene3DPart["span"];
  }
  if (p.axis !== undefined) { const ax = parseAxis(p.axis); if (ax) part.axis = typeof p.axis === "string" ? p.axis.trim().toLowerCase() : ax; }
  if (p.roll !== undefined) part.roll = num(p.roll, -360, 360, 0);
  if (p.attach === false) part.attach = false;
  if (typeof p.seeThrough === "boolean") part.seeThrough = p.seeThrough;
  const role = pick(p.role, SCENE3D_ROLES); if (role) part.role = role;
  const pivotLocal = vec3(p.pivotLocal); if (pivotLocal) part.pivotLocal = pivotLocal;
  const animationPivot = p.anim && typeof p.anim === "object" ? (p.anim as { pivot?: unknown }).pivot : undefined;
  const pivotAt = refOf(p.pivotAt) ?? refOf(animationPivot); if (pivotAt) part.pivotAt = pivotAt;
  const rot = angles3(p.rot); if (rot) part.rot = rot;
  if (Array.isArray(p.quat) && p.quat.length === 4 && p.quat.every((v) => Number.isFinite(Number(v)))) {
    const q = p.quat.map(Number) as [number, number, number, number];
    const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    // Only rescale a quaternion that is visibly not unit length: renormalising an already-unit one would nudge its last digits (and break idempotence).
    const k = Math.abs(len - 1) > 1e-3 ? len : 1;
    part.quat = [q[0] / k, q[1] / k, q[2] / k, q[3] / k];
  }
  if (Array.isArray(p.scale)) part.scale = vec3(p.scale) ?? undefined;
  else if (p.scale !== undefined) part.scale = num(p.scale, 0.01, 50, 1);
  const material = pick(p.material, SCENE3D_MATERIALS) ?? (typeof p.material === "string" && customMaterials.has(slug(p.material)) ? slug(p.material) : undefined); if (material) part.material = material;
  const color = hex(p.color); if (color) part.color = color;
  const shader = pick(p.shader, SCENE3D_SHADERS); if (shader) part.shader = shader;
  if (p.from !== undefined) part.from = num(p.from, -50, 50, 0);
  if (p.to !== undefined) part.to = num(p.to, -50, 50, 1);
  const anim = normalizeAnim(p.anim); if (anim) part.anim = anim;
  // Polygon-mesh edits (loop cuts, edge-selective bevel, creased subdivision, extrude, inset) on a box or cylinder. They win over modifiers.
  const edits = Array.isArray(p.edit) ? sanitizeEdits(p.edit) : [];
  if (edits.length && (part.type === "box" || part.type === "cylinder")) {
    const placed: Scene3DPart = { ...part, type: "mesh", edit: edits, base: { type: part.type, ...(part.size ? { size: part.size } : {}) } };
    delete placed.size; delete placed.bevel; delete placed.noise;
    return placed;
  }
  // Modifiers turn any primitive into an SDF solid (rounded, hollow, twisted, tapered...): the shape is the primitive, the placement stays on the part.
  if (Array.isArray(p.modifiers) && p.modifiers.length) {
    if(part.generator && part.vertices) {
      try {
        if(p.modifiers.length>MAX_MODIFIERS) throw Error("Too many modifiers");
        part.modifiers=p.modifiers.map(m=>roundDeep(cleanJson(m,0)) as Record<string,unknown>);
        part.vertices=deformShape(part.vertices,part.modifiers);
        return part;
      } catch(error) {
        noteRepair({kind:"lost",id,message:error instanceof Error?error.message:"Invalid geometry modifier"});
        return null;
      }
    }
    const shape = partShape(part);
    if (shape) {
      const clean = sanitizeSdf(applyModifiers(shape, p.modifiers) as SdfNode);
      if (clean) {
        const placed: Scene3DPart = { ...part, type: "sdf", sdf: clean, base: { type: part.type, ...(part.size ? { size: part.size } : {}), ...(part.bevel !== undefined ? { bevel: part.bevel } : {}) }, modifiers: (p.modifiers as unknown[]).slice(0, MAX_MODIFIERS).map((m) => cleanJson(m, 0)).filter((m): m is Record<string, unknown> => !!m && typeof m === "object") };
        delete placed.size; delete placed.bevel; delete placed.noise;
        return placed;
      }
    }
  }
  return part;
}

function normalizeSystem(params: Record<string, unknown>): Record<string, unknown> {
  const KINDS = ["client", "api", "service", "db", "cache", "queue", "cdn", "lb"];
  const nodes = (Array.isArray(params.nodes) ? params.nodes : [])
    .slice(0, 14)
    .map((n, i) => {
      const o = (n && typeof n === "object" ? n : {}) as Record<string, unknown>;
      const id = slug(o.id, `node-${i + 1}`);
      return { id, label: text(o.label ?? o.id ?? id, 24), kind: KINDS.includes(String(o.kind)) ? String(o.kind) : "service", layer: Math.round(num(o.layer, 0, 8, i)) };
    });
  const ids = new Set(nodes.map((n) => n.id));
  const edges = (Array.isArray(params.edges) ? params.edges : [])
    .slice(0, 24)
    .map((e) => (Array.isArray(e) ? [slug(e[0]), slug(e[1])] : null))
    .filter((e): e is string[] => Boolean(e && ids.has(e[0] ?? "") && ids.has(e[1] ?? "")));
  return { nodes, edges };
}

const PART_KEYS = ["id", "type", "group", "entity", "label", "desc", "parent", "level", "mate", "at", "span", "axis", "roll", "pivotAt", "pivotLocal", "attach", "seeThrough", "role", "up", "generator", "vertices", "faces", "holes", "svg", "stations", "sections", "bands", "arches", "caps", "crease", "mono", "steps", "code", "obj", "sag", "pointRefs", "link", "size", "points", "depth", "closed", "dir", "noise", "bevel", "sdf", "res", "smooth", "extent", "edit", "base", "modifiers", "pos", "rot", "quat", "scale", "material", "color", "shader", "from", "to", "speed", "phase", "anim"] as const;
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
const roundDeep = (v: unknown): unknown => (typeof v === "number" ? round6(v) : Array.isArray(v) ? v.map(roundDeep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roundDeep(x)])) : v);

/** One canonical shape per part: fixed key order and 6-decimal numbers, so equal scenes serialise identically. */
const ANIM_KEYS = ["type", "rollRadius", "axis", "axisSpace", "speed", "amp", "radius", "phase", "plane", "rot", "y", "pivot", "bias", "center", "axisVec", "inherited", "from", "to", "path"] as const;
function canonAnim(a: Scene3DAnim): Scene3DAnim {
  const out = {} as Record<string, unknown>;
  for (const k of ANIM_KEYS) { const v = (a as unknown as Record<string, unknown>)[k]; if (v !== undefined) out[k] = v; }
  return out as unknown as Scene3DAnim;
}

function canonPart(p: Scene3DPart): Scene3DPart {
  const out = {} as Record<string, unknown>;
  for (const key of PART_KEYS) {
    const v = (p as unknown as Record<string, unknown>)[key];
    if (v !== undefined) out[key] = roundDeep(key === "anim" ? canonAnim(v as Scene3DAnim) : v);
  }
  return out as unknown as Scene3DPart;
}

const EASES = ["linear", "in", "out", "inout", "step"] as const;
const TRACK_SPECIAL = new Set(["camera", "sky", "stars", "ground", "clouds"]);
/** Bound and repair a keyframe timeline written by a model. */
function normalizeTimeline(v: unknown): Scene3DTimeline | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const tracksIn = (Array.isArray(o.tracks) ? o.tracks : []).slice(0, 24).map((tr): Scene3DTrack | null => {
    if (!tr || typeof tr !== "object") return null;
    const r = tr as Record<string, unknown>;
    const target = typeof r.target === "string" ? (TRACK_SPECIAL.has(r.target) || ENTITY_PATH.test(r.target) ? r.target : slug(r.target)) : "";
    if (!target) return null;
    const keys = (Array.isArray(r.keys) ? r.keys : []).slice(0, 32).map((k): Scene3DKey | null => {
      if (!k || typeof k !== "object") return null;
      const kk = k as Record<string, unknown>;
      const key: Scene3DKey = { t: num(kk.t, 0, 600, 0) };
      if (kk.along !== undefined) key.along = num(kk.along, 0, 1, 0);
      const pos = vec3(kk.pos); if (pos) key.pos = pos;
      const rot = turns3(kk.rot); if (rot) key.rot = rot;
      if (kk.scale !== undefined) key.scale = num(kk.scale, 0, 50, 1);
      if (kk.stretch !== undefined) key.stretch = num(kk.stretch, 0.05, 20, 1);
      if (kk.opacity !== undefined) key.opacity = num(kk.opacity, 0, 1, 1);
      const c = hex(kk.color); if (c) key.color = c;
      const la = vec3(kk.lookAt); if (la) key.lookAt = la;
      const e = pick(kk.ease, EASES); if (e) key.ease = e;
      return Object.keys(key).length > 1 ? key : null;
    }).filter((k): k is Scene3DKey => k !== null).sort((a, b) => a.t - b.t);
    const out: Scene3DTrack = { target };
    if (r.scope==="part"||r.scope==="entity"||r.scope==="group") out.scope=r.scope;
    if (keys.length) out.keys = keys;
    if (target === "camera" && typeof r.follow === "string") out.follow = slug(r.follow);
    const off = vec3(r.offset); if (target === "camera" && off) out.offset = off;
    if (!TRACK_SPECIAL.has(target)) {
      if (r.rotationSpace === "local") out.rotationSpace = "local";
      // A path is points and arcs, "@part" (ride a ribbon; a bare part name works too), or a chain of those ("@entry", "@loop", "@exit"),
      // resolved against the parts once they are placed.
      const refOf = (v: unknown) => (typeof v === "string" && /^@?[\w-]+$/.test(v.trim()) ? "@" + slug(v.trim().replace(/^@/, "")) : null);
      if (typeof r.path === "string") { const ref = refOf(r.path); if (ref) out.path = ref; }
      else if (r.path && typeof r.path === "object" && !Array.isArray(r.path)) { const pts = expandPath([r.path]); if (pts.length >= 2) out.path = pts; }
      else if (Array.isArray(r.path)) {
        if (r.path.some((it) => typeof it === "string")) (out as Scene3DTrack & { chain?: unknown[] }).chain = r.path.slice(0, 16).map((it) => (typeof it === "string" ? refOf(it) : it)).filter((it) => it !== null);
        else { const pts = expandPath(r.path); if (pts.length >= 2) out.path = pts; }
      }
      if (out.path || (out as { chain?: unknown[] }).chain) {
        if (r.ride !== undefined) out.ride = num(r.ride, -50, 50, 0);
        const fw = pick(r.forward, ["x", "-x", "y", "-y", "z", "-z"] as const); if (fw) out.forward = fw;
        if (r.face === "none") out.face = "none";
        if (r.faceUntil !== undefined) out.faceUntil = num(r.faceUntil, 0, 1, 1);
      }
    }
    return out.keys || out.follow ? out : null;
    // (a chain of references is resolved to points in resolveTrackPaths, once parts are placed)
  }).filter((t): t is Scene3DTrack => t !== null);
  // One target, one track. Two tracks on the same part would multiply their transforms and fight (a path ride plus a separate fall);
  // merged, every field is read from the keys that set it, so both motions play as written.
  const merged: Scene3DTrack[] = [];
  for (const tr of tracksIn) {
    const prev = merged.find((m) => m.target === tr.target && m.scope === tr.scope);
    if (!prev) { merged.push({ ...tr, ...(tr.keys ? { keys: [...tr.keys] } : {}) }); continue; }
    prev.keys = [...(prev.keys ?? []), ...(tr.keys ?? [])].sort((a, b) => a.t - b.t).slice(0, 32);
    for (const k of ["path", "ride", "forward", "face", "faceUntil", "follow", "offset", "rotationSpace"] as const) if (prev[k] === undefined && tr[k] !== undefined) (prev as unknown as Record<string, unknown>)[k] = tr[k];
    noteRepair({ kind: "fixed", id: tr.target, message: `two timeline tracks moved "${tr.target}"; they were merged into one so they do not fight (keep one track per part)` });
  }
  const tracks = merged;
  if (!tracks.length) return undefined;
  const last = Math.max(1, ...tracks.flatMap((t) => (t.keys ?? []).map((k) => k.t)));
  return { duration: num(o.duration, 0.5, 600, last), ...(o.loop === false ? { loop: false } : {}), tracks };
}

const AUTHORING_KEYS = ["mate", "at", "span", "axis", "roll", "pivotAt", "attach"] as const;

/** The relations a part declares (anchors, spans, mates, axes, roll, pivot anchors), keyed by part id, for the resolver. */
function attachmentsOf(parts: Scene3DPart[]): Map<string, Attachments> {
  const attach = new Map<string, Attachments>();
  for (const p of parts) {
    if (!(p.mate || p.at || p.span || p.axis !== undefined || p.roll !== undefined || p.pivotAt)) continue;
    attach.set(p.id, { ...(p.mate ? { mate: p.mate } : {}), ...(p.at ? { at: p.at as Attachments["at"] } : {}), ...(p.span ? { span: p.span as Attachments["span"] } : {}), ...(p.axis !== undefined ? { axis: p.axis } : {}), ...(p.roll !== undefined ? { roll: p.roll } : {}), ...(p.pivotAt ? { pivotRef: p.pivotAt as Attachments["pivotRef"] } : {}) });
  }
  return attach;
}

/**
 * Ownership rule of the language: a part placed with "at" on another part becomes that part's child (it moves, explodes and animates
 * with it) unless it names its own parent or says "attach": false. A link that would close a loop is not made.
 */
function linkOwnership(parts: Scene3DPart[]): Scene3DPart[] {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const isAncestor = (maybe: string, of: string): boolean => {
    let cur = byId.get(of)?.parent;
    for (let hops = 0; cur && hops <= parts.length; hops++) { if (cur === maybe) return true; cur = byId.get(cur)?.parent; }
    return false;
  };
  return parts.map((p) => {
    const atRef = typeof p.at === "string" ? p.at : p.at && typeof p.at === "object" && typeof (p.at as { at?: unknown }).at === "string" ? (p.at as { at: string }).at : "";
    const ref = atRef ? parseRef(atRef)?.id : undefined;
    if (!ref || p.parent || ref === p.id || !byId.has(ref) || isAncestor(p.id, ref) || p.attach === false) return p;
    const next = { ...p, parent: ref };
    byId.set(p.id, next);
    return next;
  });
}

/**
 * "space":"world" authoring, rewritten once into the one convention the pipeline and the stored edit graph use (parent-local, as a
 * three.js Object3D): a child's numeric pos, its orientation and a numeric anim pivot become values in its parent's frame
 * (p_local = R(q_P)^-1 (x_w - P_w), q_local = q_P^-1 q_w). Relations ("at", "span", "mate", "axis", "roll", "pivotAt") mean the same in
 * both conventions and stay as written. Parent frames come from the dependency-ordered resolver, so a parent that is itself placed by an
 * anchor converts its children correctly. A part that cannot be placed is left as written: the resolving pass reports and drops it.
 */
function toLocalAuthoring(parts: Scene3DPart[], worldIds: ReadonlySet<string>): Scene3DPart[] {
  if (!worldIds.size) return parts;
  const linked = linkOwnership(parts);
  const { frames } = resolveAttachments(linked, attachmentsOf(linked), worldIds);
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  return parts.map((p, i) => {
    const parent = linked[i]!.parent;
    const F = worldIds.has(p.id) && parent ? frames.get(parent) : undefined;
    if (!F) return p;
    const inv: [number, number, number, number] = [-F.quat[0], -F.quat[1], -F.quat[2], F.quat[3]];
    const toLocal = (v: number[]) => rotateVec(inv, [(v[0] ?? 0) - F.pos[0], (v[1] ?? 0) - F.pos[1], (v[2] ?? 0) - F.pos[2]]).map(r6) as [number, number, number];
    const out: Scene3DPart = { ...p };
    if (Array.isArray(p.pos)) out.pos = toLocal(p.pos as number[]);
    // A span, mate or axis states the orientation in world terms in both modes: it stays as written, and no rotation is added beside it.
    if (p.span === undefined && p.mate === undefined && p.axis === undefined) {
      const own = p.quat && p.quat.length === 4 ? (p.quat as [number, number, number, number]) : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number]);
      const q0 = qMul(inv, own), n = Math.hypot(q0[0], q0[1], q0[2], q0[3]) || 1, q = [q0[0] / n, q0[1] / n, q0[2] / n, q0[3] / n];
      out.quat = [r6(q[0]!), r6(q[1]!), r6(q[2]!), r6(q[3]!)];
      delete out.rot;
    }
    if (p.anim?.pivot && Array.isArray(p.anim.pivot)) out.anim = { ...p.anim, pivot: toLocal(p.anim.pivot as number[]) };
    return out;
  });
}

/**
 * Resolve every part's placement (parent frames, anchors, spans, mates, axes, roll, pivot references) into plain parent-local pos / quat
 * / size, after the ownership rule (`linkOwnership`). A part whose placement cannot be evaluated (a missing parent or anchor, a cycle)
 * is removed together with everything that depends on it, and each one is reported: nothing is drawn at a guessed position.
 */
function attachAll(parts: Scene3DPart[]): Scene3DPart[] {
  const linked = linkOwnership(parts);
  const resolved = resolveAttachments(linked, attachmentsOf(linked));
  for (const r of resolved.report) noteRepair({ kind: "lost", id: r.id, message: r.message });
  return resolved.parts.filter((p) => !resolved.unresolved.has(p.id)).map(stripAuthoring);
}

function stripAuthoring(p: Scene3DPart): Scene3DPart {
  if (!AUTHORING_KEYS.some((k) => p[k] !== undefined)) return p;
  const out = { ...p };
  for (const k of AUTHORING_KEYS) delete out[k];
  return out;
}

/**
 * Motion, in world terms: a spin / swing axis becomes a world unit vector ("self" = the part's own main axis). A child with no motion of its own
 * moves with its parent (same axis, about the parent's pivot or centre), so the spokes of a spinning wheel turn with it.
 */
/**
 * Turn path references into points now that every part is placed: a ribbon or tube gives its own points (moved and turned with the
 * part), a torus or ring gives one full lap of its centre circle starting where the previous piece ended (a car entering a loop), any
 * other part gives its centre as a waypoint. A single "@ribbon" is left for the engine, which rides the exact band.
 */
function resolveTrackPaths(parts: Scene3DPart[], tl: Scene3DTimeline): void {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const place = (p: Scene3DPart, v: number[]): number[] => {
    const q = (p.quat && p.quat.length === 4 ? p.quat : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number])) as [number, number, number, number];
    const r = rotateVec(q, [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0]), c = (p.pos ?? [0, 0, 0]) as number[];
    return [r[0] + c[0]!, r[1] + c[1]!, r[2] + c[2]!].map((x) => Math.round(x * 1e4) / 1e4);
  };
  const pointsOf = (ref: string, prev: number[] | undefined, prevDir: number[] | undefined): number[][] | null => {
    const p = byId.get(ref.slice(1));
    if (!p) return null;
    if ((p.type === "ribbon" || p.type === "tube" || p.type === "stream") && Array.isArray(p.points) && p.points.length > 1) return (p.points as number[][]).map((v) => place(p, v));
    if (p.type === "torus" || p.type === "ring") {
      const R = p.size?.[0] ?? 1, c = (p.pos ?? [0, 0, 0]) as number[];
      const local = (a: number) => [Math.cos(a) * R, Math.sin(a) * R, 0]; // the torus lies in its local x-y plane (axle along z)
      let a0 = -Math.PI / 2, dir = 1;
      if (prev) {
        // start at the point of the circle nearest to where the previous piece ended, and keep travelling the same way round
        let best = Infinity;
        for (let k = 0; k < 72; k++) { const a = (k / 72) * Math.PI * 2, w = place(p, local(a)), d = Math.hypot(w[0]! - prev[0]!, w[1]! - prev[1]!, w[2]! - prev[2]!); if (d < best) { best = d; a0 = a; } }
        if (prevDir) { const t = place(p, local(a0 + 0.01)), w = place(p, local(a0)); const tang = [t[0]! - w[0]!, t[1]! - w[1]!, t[2]! - w[2]!]; if (tang[0]! * prevDir[0]! + tang[1]! * prevDir[1]! + tang[2]! * prevDir[2]! < 0) dir = -1; }
      }
      void c;
      return Array.from({ length: 49 }, (_, k) => place(p, local(a0 + dir * (k / 48) * Math.PI * 2)));
    }
    return [(p.pos ?? [0, 0, 0]) as number[]];
  };
  for (const tr of tl.tracks) {
    const t = tr as Scene3DTrack & { chain?: unknown[] };
    const items = t.chain ?? (typeof t.path === "string" ? [t.path] : null);
    delete t.chain;
    if (!items) continue;
    const single = items.length === 1 && typeof items[0] === "string" ? byId.get((items[0] as string).slice(1)) : null;
    if (single && single.type === "ribbon") { t.path = items[0] as string; continue; }
    const out: number[][] = [];
    let ok = true;
    for (const it of items) {
      const last = out[out.length - 1], before = out[out.length - 2];
      const dir = last && before ? [last[0]! - before[0]!, last[1]! - before[1]!, last[2]! - before[2]!] : undefined;
      const pts = typeof it === "string" ? pointsOf(it, last, dir) : expandPath([it]);
      if (!pts || !pts.length) { ok = false; noteRepair({ kind: "lost", id: t.target, message: `track "${t.target}" follows ${typeof it === "string" ? `"${it}"` : "a path piece"}, which is not a part or a path: that piece was skipped` }); continue; }
      for (const v of pts) { const l = out[out.length - 1]; if (!l || Math.hypot(v[0]! - l[0]!, v[1]! - l[1]!, v[2]! - l[2]!) > 1e-4) out.push(v); }
    }
    if (out.length >= 2) { t.path = out.slice(0, 160); if (!ok || items.length > 1 || typeof items[0] === "string") noteRepair({ kind: "fixed", id: t.target, message: `track "${t.target}" follows ${items.map((i) => (typeof i === "string" ? i : "a path piece")).join(" → ")} as one continuous path` }); }
    else delete t.path;
  }
}

/**
 * A rope, cable or wire written through anchors on other parts ("points":["@tower.top","@tower-2.top"], with "sag" to hang): each anchor
 * becomes the exact world point on that part, and the tube is placed in world terms (its points ARE the world path).
 */
function resolvePointRefs(parts: Scene3DPart[]): Scene3DPart[] {
  if (!parts.some((p) => Array.isArray(p.pointRefs))) return parts;
  const byId = new Map(parts.map((p) => [p.id, p]));
  const quatOf = (p: Scene3DPart) => (p.quat && p.quat.length === 4 ? p.quat : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number])) as [number, number, number, number];
  return parts.map((p) => {
    if (!Array.isArray(p.pointRefs)) return p;
    const pts: number[][] = [];
    for (const q of p.pointRefs) {
      if (Array.isArray(q)) { pts.push((q as number[]).slice(0, 3)); continue; }
      const r = parseRef(q), t = r && byId.get(r.id);
      if (!r || !t) { noteRepair({ kind: "lost", id: p.id, message: `the path of "${p.id}" names "${String(typeof q === "string" ? q : (q as { at?: unknown }).at)}", which is not a part` }); continue; }
      const l = localAnchor(t, r.anchor), w = rotateVec(quatOf(t), [l[0]!, l[1]!, l[2]!]), c = (t.pos ?? [0, 0, 0]) as number[];
      pts.push([0, 1, 2].map((k) => r6(c[k]! + w[k]! + (r.offset[k] ?? 0))));
    }
    const out: Scene3DPart = { ...p };
    delete out.pointRefs;
    if (pts.length < 2) return out;
    const sag = typeof p.sag === "number" ? p.sag : 0;
    out.points = (pts.length === 2 && sag > 0
      ? Array.from({ length: 17 }, (_, i) => { const t = i / 16; return [0, 1, 2].map((k) => r6(pts[0]![k]! + (pts[1]![k]! - pts[0]![k]!) * t - (k === 1 ? 4 * sag * t * (1 - t) : 0))); })
      : pts) as unknown as Scene3DPart["points"];
    out.pos = [0, 0, 0]; out.quat = [0, 0, 0, 1]; delete out.rot;
    return out;
  });
}

/**
 * Live links: each end of a "link" becomes a point fixed in its part's own frame (the anchor, plus any offset), and the part is placed
 * between the two points at rest (centre, direction along its main axis, length). The engine keeps it there every frame as the parts move.
 */
function resolveLinks(parts: Scene3DPart[]): Scene3DPart[] {
  parts = resolvePointRefs(parts);
  if (!parts.some((p) => Array.isArray(p.link))) return parts;
  const byId = new Map(parts.map((p) => [p.id, p]));
  const quatOf = (p: Scene3DPart) => (p.quat && p.quat.length === 4 ? p.quat : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number])) as [number, number, number, number];
  return parts.map((p) => {
    if (!Array.isArray(p.link)) return p;
    const [ra, rb, flag] = p.link as unknown[];
    const A = parseRef(ra), B = parseRef(rb), pa = A && byId.get(A.id), pb = B && byId.get(B.id);
    if (!A || !B || !pa || !pb || pa.id === p.id || pb.id === p.id) { noteRepair({ kind: "lost", id: p.id, message: `link on "${p.id}" needs two anchors on other parts, like ["@humerus.top","@radius.top"]` }); const out = { ...p }; delete out.link; return out; }
    const la = localAnchor(pa, A.anchor).map((v, k) => v + (A.offset[k] ?? 0)) as [number, number, number];
    const lb = localAnchor(pb, B.anchor).map((v, k) => v + (B.offset[k] ?? 0)) as [number, number, number];
    const world = (q: Scene3DPart, l: number[]) => { const r = rotateVec(quatOf(q), [l[0]!, l[1]!, l[2]!]), c = (q.pos ?? [0, 0, 0]) as number[]; return [c[0]! + r[0]!, c[1]! + r[1]!, c[2]! + r[2]!]; };
    const wa = world(pa, la), wb = world(pb, lb), d = [wb[0]! - wa[0]!, wb[1]! - wa[1]!, wb[2]! - wa[2]!], len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1e-3;
    const out: Scene3DPart = { ...p, link: { a: { id: pa.id, local: la.map(r6) as [number, number, number] }, b: { id: pb.id, local: lb.map(r6) as [number, number, number] }, ...(flag === "bulge" ? { bulge: true } : {}) } };
    out.pos = [0, 1, 2].map((k) => r6((wa[k]! + wb[k]!) / 2)) as [number, number, number];
    // main axis (+y for cylinder, capsule, cone, box height) turned onto the link's direction; its length set to the distance
    const u = d.map((v) => v / len), y = [0, 1, 0], dot = u[1]!, cx = [y[1]! * u[2]! - y[2]! * u[1]!, y[2]! * u[0]! - y[0]! * u[2]!, y[0]! * u[1]! - y[1]! * u[0]!];
    const q = dot < -0.999999 ? [1, 0, 0, 0] : (() => { const w = 1 + dot, n = Math.hypot(cx[0]!, cx[1]!, cx[2]!, w); return [cx[0]! / n, cx[1]! / n, cx[2]! / n, w / n]; })();
    out.quat = q.map(r6) as [number, number, number, number]; delete out.rot;
    const sz = [...((p.size ?? []) as number[])];
    if (p.type === "cylinder") { sz[0] = sz[0] ?? 0.05; sz[1] = sz[1] ?? sz[0]; sz[2] = r6(len); }
    else if (p.type === "capsule") { const r = sz[0] ?? 0.05; sz[0] = r; sz[1] = r6(Math.max(0.01, len - 2 * r)); }
    else if (p.type === "cone") { sz[0] = sz[0] ?? 0.05; sz[1] = r6(len); }
    else if (p.type === "box") { sz[0] = sz[0] ?? 0.05; sz[1] = r6(len); sz[2] = sz[2] ?? sz[0]; }
    out.size = sz;
    return out;
  });
}
const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

function finishMotion(keepComputed: boolean, parts: Scene3DPart[]): Scene3DPart[] {
  const frames = worldFrames(parts, new Set(), true); // after the hierarchy pass: pos / quat are world
  const byId = new Map(parts.map((p) => [p.id, p]));
  const out = new Map<string, Scene3DPart>();
  const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
  const order = [...parts].sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
  for (const p of order) {
    let next = p;
    const a = p.anim;
    if (a && (a.type === "spin" || a.type === "swing" || a.type === "slide") && keepComputed && a.axisVec) {
      next = p;
    } else if (a && (a.type === "spin" || a.type === "swing" || a.type === "slide")) {
      const own = frames.get(p.id);
      const bind = a.axisSpace === "local" ? own : a.axisSpace === "parent" && p.parent ? frames.get(p.parent) : undefined;
      const unit = worldAnimAxis(p, a.axis ?? "y", own);
      const v = unit && bind && a.axis !== "self" ? rotateVec(bind.quat, unit) : unit;
      if (v) next = { ...p, anim: { ...a, axisVec: [r5(v[0]), r5(v[1]), r5(v[2])] } };
    } else if (!a && p.parent) {
      const parent = out.get(p.parent) ?? byId.get(p.parent);
      const pa = parent?.anim;
      if (parent && pa && ((pa.type === "spin" || pa.type === "swing") && pa.axisVec)) next = { ...p, anim: { ...pa, inherited: true, pivot: pa.pivot ?? ((parent.pos ?? [0, 0, 0]) as [number, number, number]) } };
      // a child of a bobbing, sliding or orbiting part rides along (the engine carries it in its parent's motion frame)
      else if (parent && pa && (pa.type === "bob" || pa.type === "slide" || pa.type === "orbit")) next = { ...p, anim: { ...pa, inherited: true } };
    }
    out.set(p.id, next);
  }
  return parts.map((p) => out.get(p.id) ?? p);
}

/**
 * `normalizeScene3D` plus the list of everything it changed or dropped (see `SceneRepair`). Use this wherever a model's scene is accepted,
 * so the model is told what was fixed and what was lost instead of repeating the same mistake.
 */
export function normalizeScene3DReport(input: unknown): { spec: Scene3DSpec | null; repairs: SceneRepair[] } {
  const { value, repairs } = withRepairs(() => normalizeScene3D(input));
  return { spec: value, repairs };
}

/** Clamp, repair and bound an untrusted scene spec. Returns null when there is nothing to draw. Never throws. */
export function normalizeScene3D(input: unknown): Scene3DSpec | null {
  if (typeof input === "string") {
    try { input = JSON.parse(input); } catch { return null; }
  }
  return normalizeScene(input);
}

function normalizeScene(input: unknown): Scene3DSpec | null {
  try {
    const raw = (typeof input === "string" ? JSON.parse(input) : input) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

    const asset = raw.asset !== undefined ? predictAsset(raw.asset) : undefined;
    if (raw.asset !== undefined && !asset) noteRepair({ kind: "lost", message: `"${text(raw.asset, 40)}" is not a catalogue asset: use one of the listed ids, or build it from parts` });
    if (raw.space !== undefined && raw.space !== "world" && raw.space !== "local") noteRepair({ kind: "lost", message: `"space" must be "world" or "local"; read as "local"` });
    // A scene that carries its authoring graph is rebuilt from the graph (so normalising a normalised scene gives the same scene).
    const graphIn = raw.graph && typeof raw.graph === "object" && !Array.isArray(raw.graph) ? (raw.graph as Record<string, unknown>) : null;
    const partsIn = Array.isArray(graphIn?.parts) ? (graphIn?.parts as unknown[]) : Array.isArray(raw.parts) ? raw.parts : [];
    if (partsIn.length > MAX_PARTS) noteRepair({ kind: "lost", message: `${partsIn.length} parts were written; only the first ${MAX_PARTS} are kept (use ops like radial/array/mirror to repeat parts)` });
    const hasSystem = asset === "system" || (raw.nodes !== undefined && asset === undefined);
    const rawOps = Array.isArray(graphIn?.ops) ? (graphIn?.ops as unknown[]) : Array.isArray(raw.ops) ? raw.ops : [];

    // Custom materials first: parts and recipes may reference them by name.
    const defs: Record<string, Scene3DMaterialDef> = {};
    const customMaterials = new Set<string>();
    // The author's own materials come first and win; a recipe's materials (a heart's wet tissue) only fill names the author left free.
    const addMaterials = (src: unknown, authored: boolean) => {
      if (!src || typeof src !== "object") return;
      for (const [name, d] of Object.entries(src as Record<string, unknown>).slice(0, 12)) {
        const key = slug(name);
        if (!key || !d || typeof d !== "object" || (!authored && defs[key])) continue;
        const o = d as Record<string, unknown>, def: Scene3DMaterialDef = {};
        const c = hex(o.color); if (c) def.color = c;
        if (o.metalness !== undefined) def.metalness = num(o.metalness, 0, 1, 0);
        if (o.roughness !== undefined) def.roughness = num(o.roughness, 0.02, 1, 0.5);
        if (o.clearcoat !== undefined) def.clearcoat = num(o.clearcoat, 0, 1, 0);
        if (o.clearcoatRoughness !== undefined) def.clearcoatRoughness = num(o.clearcoatRoughness, 0, 1, 0.1);
        if (o.opacity !== undefined) def.opacity = num(o.opacity, 0.05, 1, 1);
        if (o.ior !== undefined) def.ior = num(o.ior, 1, 2.4, 1.45);
        if (o.emissive !== undefined) def.emissive = num(o.emissive, 0, 4, 0);
        if (o.sheen !== undefined) def.sheen = num(o.sheen, 0, 1, 0);
        if (Object.keys(defs).length >= 12 && !defs[key]) break;
        defs[key] = def; customMaterials.add(key);
      }
    };
    addMaterials(raw.materials, true);
    const makePart = (part: unknown, index: number) => normalizePart(part, index, customMaterials);
    const madeParts = partsIn.slice(0, MAX_PARTS).map(makePart).filter((p): p is Scene3DPart => p !== null);
    // The scene's declared "space" is the only thing that decides how a child's numbers are read (see resolveAttachments):
    // "local" (default, as in three.js) = offsets in the parent's frame; "world" = where the part is in the scene.
    const userParts = madeParts;
    // A stored authoring graph is already parent-local (see toLocalAuthoring): only fresh parts are read by the declared space.
    const userWorld = !graphIn && raw.space === "world";
    if (!asset && !userParts.length && !hasSystem && !rawOps.length) {
      // A live scene starts empty: the stream fills it in.
      return raw.live === true ? { height: Math.round(num(raw.height, 240, 560, 380)), live: true } : null;
    }
    const spec: Scene3DSpec = { height: Math.round(num(raw.height, 240, 560, 380)) };
    if (Object.keys(defs).length) spec.materials = defs;
    const quality = pick(raw.quality, ["low", "medium", "high"] as const); if (quality) spec.quality = quality;
    const look = pick(raw.look, ["toon", "realistic"] as const); if (look) spec.look = look;
    const cam = raw.camera === "ortho" ? "orthographic" : pick(raw.camera, ["perspective", "orthographic"] as const); if (cam === "orthographic") spec.camera = cam;
    const backend = pick(raw.renderer, ["auto", "webgl", "webgpu"] as const); if (backend && backend !== "auto") spec.renderer = backend;
    const formula = cleanLatex(raw.formula, 240); if (formula) spec.formula = formula;
    const finalAsset = asset ?? (hasSystem ? "system" : undefined);
    const paramsIn = { ...(raw.params && typeof raw.params === "object" ? (raw.params as Record<string, unknown>) : {}) } as Record<string, unknown>;

    // Recipes (propeller, train, falcon-9...) are parts + ops; their parts come first, then yours, then both op lists run in order.
    const recipe = finalAsset ? RECIPES[finalAsset]?.(paramsIn) : undefined;
    if (recipe?.materials) { addMaterials(recipe.materials, false); if (Object.keys(defs).length) spec.materials = defs; }
    const descs = finalAsset ? RECIPE_DESCS[finalAsset] : undefined;
    const recipeMade = recipe ? recipe.parts.map(makePart).filter((p): p is Scene3DPart => p !== null).map((p) => (p.label && !p.desc && descs?.[p.group ?? p.id] ? { ...p, desc: descs[p.group ?? p.id] } : p)) : [];
    const recipeWorld = (recipe as { space?: string } | undefined)?.space === "world";
    const uniqueParts = (list: Scene3DPart[]): Scene3DPart[] => {
      const seen = new Set<string>();
      return list.map((p) => {
        let id = p.id, k = 1;
        while (seen.has(id)) id = `${p.id}-${++k}`;
        seen.add(id);
        if (id !== p.id) noteRepair({ kind: "lost", id, message: `two parts were both called "${p.id}": the second is now "${id}", so references to "${p.id}" mean the first` });
        return id === p.id ? p : { ...p, id };
      });
    };
    // One coordinate convention from here on: parts written in scene coordinates (a "world" scene or recipe) are rewritten parent-local.
    const named = uniqueParts([...recipeMade, ...userParts]);
    const worldIds = new Set(named.filter((_, i) => (i < recipeMade.length ? recipeWorld : userWorld)).map((p) => p.id));
    const preOps = toLocalAuthoring(named, worldIds);
    const allOps = [...(recipe?.ops ?? []), ...rawOps];
    // 1. attachments (anchors, spans, axes) become plain numbers, 2. ops expand and combine (copying whole subtrees),
    // 3. local transforms compose into world transforms, 4. motion axes and rigid-body motion inheritance.
    // A scene that went through normalisation already (its children carry a computed level and no authoring graph came with it) is in world
    // space: composing parent transforms again would move every child twice. Only scenes being authored are resolved.
    const alreadyResolved = !graphIn && preOps.some((q) => q.parent && q.level !== undefined) && !preOps.some((q) => q.at || q.span || q.axis !== undefined || q.pivotAt);
    // An authored scene is rebuilt from its stored graph (rounded parts) on the next pass: build from the same rounded parts now, so the
    // second pass computes from identical numbers (idempotence to the last digit).
    const storesGraph = !alreadyResolved && (allOps.length > 0 || preOps.some((q) => q.parent || q.mate || q.at || q.span || q.axis !== undefined || q.roll !== undefined || q.pivotAt));
    if (allOps.length > 40) noteRepair({ kind: "lost", message: `${allOps.length} ops were written; only the first 40 run` });
    const attached = alreadyResolved ? preOps : attachAll(storesGraph ? preOps.map(canonPart) : preOps);
    const compose = (list: Scene3DPart[]) => (alreadyResolved ? list : resolveHierarchy(list));
    // Ops on a world-space scene (a recipe or parts written in world coordinates) place copies in world frames; the stored graph says so.
    const worldOps = !alreadyResolved && (userWorld || recipeWorld || graphIn?.world === true);
    const composed = resolveOwnership(compose(uniqueParts(applyOps(attached, allOps.slice(0, 40), { resolved: alreadyResolved, makePart, world: worldOps }).slice(0, MAX_PARTS))));
    const rawTl = raw.timeline ?? (recipe as { timeline?: unknown } | undefined)?.timeline;
    const tlTargets = new Set<string>(((rawTl as { tracks?: Array<{ target?: unknown }> } | undefined)?.tracks ?? []).map((t) => (typeof t?.target === "string" ? slug(t.target) : "")).filter(Boolean));
    const rig = normalizeRig(raw.rig ?? (recipe as { rig?: unknown } | undefined)?.rig);
    const parts = finishMotion(alreadyResolved, applyRig(alreadyResolved ? composed : resolveLinks(composed), rig)).map(stripAuthoring).map(canonPart);
    const authoredOps = allOps.slice(0, 40).map((o) => cleanJson(o, 0)).filter((o): o is Record<string, unknown> => !!o && typeof o === "object" && !Array.isArray(o));
    if (!alreadyResolved && (authoredOps.length || preOps.some((q) => q.parent || q.mate || q.at || q.span || q.axis !== undefined || q.roll !== undefined || q.pivotAt))) spec.graph = { parts: preOps.map(canonPart), ops: authoredOps, ...(worldOps ? { world: true } : {}) };
    // Ops that produced nothing (and no asset) leave nothing to draw: say so instead of returning an empty scene.
    if (!finalAsset && !parts.length) return null;
    if (recipe) {
      if (recipe.view) spec.view = recipe.view;
      if (recipe.always) spec.always = true;
      // provenance: a catalogue model (tested, deterministic). Review loops leave it alone; edits the user asks for still apply.
      spec.recipe = finalAsset;
      // floating subjects (organs, cells, aircraft, rotors) carry no contact shadow unless the author asks for one
      if ((recipe as { floor?: boolean }).floor === false && raw.floor !== true) spec.floor = false;
      if (recipe.labels && raw.labels === undefined) spec.labels = recipe.labels;
      if (recipe.height && raw.height === undefined) spec.height = recipe.height;
    } else if (finalAsset) spec.asset = finalAsset;
    if (finalAsset === "system") {
      Object.assign(paramsIn, { nodes: paramsIn.nodes ?? raw.nodes, edges: paramsIn.edges ?? raw.edges });
      spec.params = normalizeSystem(paramsIn);
    } else if (finalAsset === "planet") {
      spec.params = { ...(hex(paramsIn.color) ? { color: hex(paramsIn.color) } : {}), ...(hex(paramsIn.glow) ? { glow: hex(paramsIn.glow) } : {}), ...(paramsIn.ring ? { ring: true } : {}) };
    } else if (finalAsset === "atom") {
      spec.params = { electrons: Math.round(num(paramsIn.electrons, 1, 4, 3)) };
    } else if (finalAsset === "gear-train") {
      spec.params = {
        teeth: Math.round(num(paramsIn.teeth, 8, 40, 16)),
        ...(paramsIn.driven !== undefined ? { driven: Math.round(num(paramsIn.driven, 6, 40, 10)) } : {}),
        ...(paramsIn.rpm !== undefined ? { rpm: num(paramsIn.rpm, -60, 60, 6) } : {}),
      };
    } else if (finalAsset === "surface" || finalAsset === "loss-landscape") {
      spec.params = {
        ...(expr(paramsIn.expr) ? { expr: expr(paramsIn.expr) } : {}),
        range: num(paramsIn.range, 0.5, 30, 5),
        ...(pick(paramsIn.colormap, ["viridis", "heat", "cool"] as const) ? { colormap: pick(paramsIn.colormap, ["viridis", "heat", "cool"] as const) } : {}),
        ...(Array.isArray(paramsIn.axes) ? { axes: paramsIn.axes.slice(0, 3).map((a) => text(a, 14)) } : {}),
        ...(finalAsset === "loss-landscape" ? { steps: Math.round(num(paramsIn.steps, 5, 300, 90)), ...(Array.isArray(paramsIn.start) ? { start: [num(paramsIn.start[0], -30, 30, -3.6), num(paramsIn.start[1], -30, 30, 3.2)] } : {}) } : {}),
      };
    } else if (finalAsset === "curve") {
      spec.params = {
        ...(Array.isArray(paramsIn.points) ? { points: paramsIn.points.slice(0, 40).filter((q): q is unknown[] => Array.isArray(q) && q.length >= 3).map((q) => [num(q[0], -60, 60, 0), num(q[1], -60, 60, 0), num(q[2], -60, 60, 0)]) } : {}),
        ...(expr(paramsIn.x) ? { x: expr(paramsIn.x) } : {}),
        ...(expr(paramsIn.y) ? { y: expr(paramsIn.y) } : {}),
        ...(expr(paramsIn.z) ? { z: expr(paramsIn.z) } : {}),
        ...(Array.isArray(paramsIn.t) ? { t: [num(paramsIn.t[0], -1000, 1000, 0), num(paramsIn.t[1], -1000, 1000, 12.5)] } : {}),
        ...(hex(paramsIn.color) ? { color: hex(paramsIn.color) } : {}),
      };
    } else if (finalAsset === "scatter") {
      spec.params = {
        clusters: (Array.isArray(paramsIn.clusters) ? paramsIn.clusters : []).slice(0, 6).map((c, i) => {
          const o = (c && typeof c === "object" ? c : {}) as Record<string, unknown>;
          return { label: text(o.label ?? `Cluster ${i + 1}`, 24), center: vec3(o.center) ?? [i * 2 - 2, 0, 0], spread: num(o.spread, 0.05, 3, 0.55), count: Math.round(num(o.count, 5, 140, 60)), ...(hex(o.color) ? { color: hex(o.color) } : {}) };
        }),
        ...(Array.isArray(paramsIn.axes) ? { axes: paramsIn.axes.slice(0, 3).map((a) => text(a, 14)) } : {}),
        seed: Math.round(num(paramsIn.seed, 0, 9999, 0)),
      };
      if (!(spec.params.clusters as unknown[]).length) delete spec.params.clusters;
    } else if (finalAsset === "neural-net") {
      spec.params = { layers: (Array.isArray(paramsIn.layers) ? paramsIn.layers : [3, 5, 4, 2]).slice(0, 6).map((n) => Math.round(num(n, 1, 8, 3))) };
    } else if (finalAsset === "projectile") {
      spec.params = { angle: num(paramsIn.angle, 5, 85, 45), speed: num(paramsIn.speed, 2, 16, 9), gravity: num(paramsIn.gravity, 1, 24, 9.81) };
    } else if (finalAsset === "collision") {
      spec.params = { m1: num(paramsIn.m1, 200, 5000, 1200), m2: num(paramsIn.m2, 200, 5000, 1800), v1: num(paramsIn.v1, 1, 40, 14), v2: num(paramsIn.v2, -40, 40, -8), restitution: num(paramsIn.restitution, 0, 1, 0.25) };
    } else if (finalAsset === "pendulum") {
      spec.params = { length: num(paramsIn.length, 0.6, 4, 2), gravity: num(paramsIn.gravity, 1, 24, 9.81), damping: num(paramsIn.damping, 0, 0.8, 0.04) };
    }
    const vars = normalizeVars(raw.vars); if (vars.length) spec.vars = vars;
    if (parts.length) spec.parts = parts;
    if (rig.length && parts.length) spec.rig = rig;
    if (raw.title) spec.title = text(raw.title, 80);
    if (raw.plan && typeof raw.plan === "object") { const pl = cleanJson(raw.plan, 0); if (pl && JSON.stringify(pl).length <= 3000) spec.plan = pl; }
    const view = pick(raw.view, SCENE3D_VIEWS); if (view) spec.view = view;
    if (raw.always === true) spec.always = true;
    if (raw.labels === "all" || raw.labels === true) spec.labels = "all";
    else if (raw.labels === "callout") spec.labels = "callout";
    if (raw.autoRotate === false) spec.autoRotate = false;
    if (raw.floor === false) spec.floor = false;
    else if (raw.floor === true) spec.floor = true;
    if (typeof raw.recipe === "string" && /^[a-z0-9-]{1,40}$/.test(raw.recipe) && !spec.recipe) spec.recipe = raw.recipe;

    const steps = (Array.isArray(raw.steps) && raw.steps.length ? raw.steps : Array.isArray(recipe?.steps) ? recipe.steps : [])
      .slice(0, 10)
      .map((s): Scene3DStep | null => {
        if (!s || typeof s !== "object") return null;
        const o = s as Record<string, unknown>;
        const body = text(o.text ?? o.note ?? o.caption, 280);
        if (!body) return null;
        const step: Scene3DStep = { text: body };
        const f = cleanLatex(o.formula, 240); if (f) step.formula = f;
        if (o.title) step.title = text(o.title, 60);
        const ids = (v: unknown) => (v === undefined ? [] : ([] as unknown[]).concat(v)).slice(0, 8).map((x) => slug(x)).filter(Boolean);
        if (ids(o.focus).length) step.focus = ids(o.focus);
        if (ids(o.highlight).length) step.highlight = ids(o.highlight);
        if (o.explode !== undefined) step.explode = num(o.explode, 0, 1, 0);
        if (ids(o.show).length) step.show = ids(o.show);
        if (ids(o.hide).length) step.hide = ids(o.hide);
        if (o.vars && typeof o.vars === "object") {
          const vv: Record<string, number> = {};
          for (const [k, v] of Object.entries(o.vars as Record<string, unknown>).slice(0, 4)) if (/^[a-zA-Z_][a-zA-Z0-9_]{0,15}$/.test(k)) vv[k] = num(v, -1000, 1000, 0);
          if (Object.keys(vv).length) step.vars = vv;
        }
        const cam = o.camera as Record<string, unknown> | undefined;
        if (cam && typeof cam === "object" && vec3(cam.pos)) step.camera = { pos: vec3(cam.pos) as [number, number, number], ...(vec3(cam.target) ? { target: vec3(cam.target) as [number, number, number] } : {}) };
        const v = pick(o.view, SCENE3D_VIEWS); if (v) step.view = v;
        if (o.ms !== undefined) step.ms = num(o.ms, 1500, 20000, 4000);
        if (o.at !== undefined) step.at = num(o.at, 0, 600, 0);
        return step;
      })
      .filter((s): s is Scene3DStep => s !== null);
    if (steps.length) spec.steps = steps;
    const tl = normalizeTimeline(raw.timeline ?? (recipe as { timeline?: unknown } | undefined)?.timeline); if (tl) spec.timeline = tl;
    // a track whose target is no part, group or world element moves nothing: say so (it goes back to the model with the ids that exist)
    if (tl && spec.parts?.length && !alreadyResolved) {
      const known = new Set<string>(["camera", "sky", "stars", "ground", "clouds", "sun", "light", "fog", "world", "scene", ...spec.parts.map((p) => p.id), ...spec.parts.map((p) => p.group ?? ""), ...entityPaths(spec.parts).keys()]);
      for (const t of tl.tracks) if (t.target && !known.has(t.target)) noteRepair({ kind: "lost", message: `timeline track "${t.target}" names no part or group, so it moves nothing: target one of ${[...new Set(spec.parts.map((p) => p.group ?? p.id))].slice(0, 10).join(", ")}` });
    }
    if (tl && spec.parts?.length) {
      const ps=spec.parts, paths=entityPaths(ps);
      for (const track of tl.tracks) if (track.scope) {
        const exists = track.scope==="entity" ? paths.has(track.target) : ps.some(p=>(track.scope==="part"?p.id:p.group)===track.target);
        if(!exists) noteRepair({kind:"lost",message:"Unknown "+track.scope+" target "+track.target});
      }
    }
    if (tl && spec.parts?.length) resolveTrackPaths(spec.parts, tl);
    if(raw.drivers!==undefined){
      try{
        const links=resolveDrivers(raw.drivers,spec.parts??[]);
        if(links.length)spec.drivers=links;
      }catch(e){noteRepair({kind:"lost",message:e instanceof Error?e.message:"Invalid motion drivers"});}
    }
    const envIn = raw.environment && typeof raw.environment === "object" ? (raw.environment as Record<string, unknown>) : recipe?.environment && typeof recipe.environment === "object" ? recipe.environment : null;
    if (envIn) {
      const e: Scene3DEnvironment = {};
      const sky = hex(envIn.sky); if (sky) e.sky = sky;
      if (envIn.ground === true) e.ground = true; else { const g = hex(envIn.ground); if (g) e.ground = g; }
      if (envIn.stars === true) e.stars = true;
      if (envIn.clouds === true) e.clouds = true;
      if (Object.keys(e).length) spec.environment = e;
    }

    // Canonical key order, so equal scenes serialise identically (stable caching, diffing and idempotence).
    const ordered = {} as Record<string, unknown>;
    for (const key of ["height", "live", "asset", "params", "plan", "parts", "title", "view", "labels", "formula", "quality", "renderer", "look", "camera", "materials", "vars", "autoRotate", "floor", "always", "steps", "timeline", "rig", "drivers", "environment", "graph", "recipe"]) {
      const v = (spec as unknown as Record<string, unknown>)[key];
      if (v !== undefined) ordered[key] = v;
    }
    if (JSON.stringify(ordered).length > SCENE_MAX_CHARS) {
      delete ordered.graph;
      if (JSON.stringify(ordered).length > SCENE_MAX_CHARS) { noteRepair({ kind: "lost", message: `the scene is larger than ${SCENE_MAX_CHARS} characters` }); return null; }
      noteRepair({ kind: "lost", message: "the authoring graph was too large to keep, so later edits rebuild from the expanded parts" });
    }
    return ordered as unknown as Scene3DSpec;
  } catch {
    return null;
  }
}

/** Compact catalogue for the prompt. */
export function buildSceneCatalog(): string {
  return Object.entries(SCENE3D_ASSETS)
    .map(([id, a]) => `- ${id}: ${a.summary} Groups: ${a.groups.join(", ")}.${a.params ? ` params ${a.params}` : ""}`)
    .join("\n");
}
