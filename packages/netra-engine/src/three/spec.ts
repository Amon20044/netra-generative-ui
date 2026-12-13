import {resolveDrivers,type ResolvedDriver} from "./drivers.js";
import { resolveAuthoredFrames } from "./frames.js";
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
import { sanitizeSdf } from "./sdf.generated.js";
import { sanitizeEdits } from "./meshkit.generated.js";
import { resolveHierarchy } from "./hierarchy.js";
import { applyRig, fixRotors, normalizeRig, type RigEntry } from "./rig.js";
import { boxOf, halfExtents, localAnchor, orientedQuat, parseAxis, parseRef, resolveAttachments, worldAnimAxis, worldFrames, type Attachments } from "./anchors.js";
import { applyModifiers, partShape, type SdfNode } from "./sdfParts.js";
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

/** Closest asset id for a free-form name: exact, alias, then token overlap. Returns undefined if nothing is close. */
export function predictAsset(name: unknown): string | undefined {
  const key = slug(name);
  if (!key) return undefined;
  if (SCENE3D_ASSETS[key]) return key;
  if (ASSET_ALIASES[key]) return ASSET_ALIASES[key];
  const tokens = key.split("-");
  for (const t of tokens) {
    if (SCENE3D_ASSETS[t]) return t;
    if (ASSET_ALIASES[t]) return ASSET_ALIASES[t];
  }
  // Substring matching only for real words: "a" is inside half the asset names and must never pick one.
  if (key.length >= 4) for (const id of Object.keys(SCENE3D_ASSETS)) if (key.includes(id) || id.includes(key)) return id;
  return undefined;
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
   * What the part IS, so tools never have to guess from its name: "blade" (radiates from a hub), "vessel" (holds something: floor, open top),
   * "duct" (open tube), "enclosure" (a casing or housing: drawn see-through so its contents show), "wheel", "shaft", "ground".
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
  if (!raw || typeof raw !== "object") { noteRepair({ kind: "lost", message: `part #${index + 1} is not an object and was dropped` }); return null; }
  let p = raw as Record<string, unknown>;
  // A baked part (sdf or mesh) keeps the primitive it came from: re-derive from it, so its modifiers / edits can be changed and re-applied.
  if (p.base && typeof p.base === "object" && (p.type === "sdf" || p.type === "mesh")) {
    const b = p.base as Record<string, unknown>;
    p = { ...p, type: b.type, size: b.size ?? p.size, bevel: b.bevel ?? p.bevel, sdf: undefined };
  }
  // rope-like names are tubes along their points (a cable, wire or chain is never a ball)
  if (typeof p.type === "string" && /^(rope|cable|wire|catenary|chain|line|polyline|spline|curve|path|hose|string|strand)$/i.test(p.type.trim())) p = { ...p, type: "tube" };
  const type = pick(p.type, SCENE3D_PRIMS) ?? "sphere";
  if (p.type !== undefined && type === "sphere" && p.type !== "sphere") noteRepair({ kind: "lost", id: typeof p.id === "string" ? p.id : undefined, message: `part ${typeof p.id === "string" ? `"${p.id}"` : `#${index + 1}`}: unknown type "${String(p.type).slice(0, 24)}" was drawn as a sphere (types: ${SCENE3D_PRIMS.join(", ")})` });
  // Only a string or number can name a part: an object would stringify to "[object Object]" and collide with every other one.
  const id = slug(typeof p.id === "string" || typeof p.id === "number" ? p.id : "", `part-${index + 1}`);
  const part: Scene3DPart = { id, type };
  if (p.group) part.group = slug(p.group, id);
  if (typeof p.entity === "string" && ENTITY_PATH.test(p.entity)) part.entity = p.entity;
  if (p.label) part.label = text(p.label, 32);
  if (p.desc) part.desc = text(p.desc, 160);
  if (typeof p.parent === "string" || typeof p.parent === "number") { const pa = slug(p.parent); if (pa && pa !== id) part.parent = pa; }
  // `level` is only ever written by normalisation: a part that carries it is already in world space (see `alreadyResolved`).
  if (typeof p.level === "number" && Number.isFinite(p.level)) part.level = Math.max(0, Math.min(16, Math.round(p.level)));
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
    const tree = sanitizeSdf(p.sdf ?? p.tree);
    if (!tree) { noteRepair({ kind: "lost", id: typeof p.id === "string" ? p.id : undefined, message: `part ${typeof p.id === "string" ? `"${p.id}"` : `#${index + 1}`}: its sdf tree is not valid, so it was dropped` }); return null; }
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
  if (p.seeThrough === false) part.seeThrough = false;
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
  // A thin shell of a cylinder or cone is a duct, casing, nacelle, pipe or nozzle: open at both ends, built EXACTLY as a lathe ring.
  // (An SDF shell caps the ends, hides what is inside, and breaks into noise when the wall is thinner than a voxel.)
  const only = Array.isArray(p.modifiers) && p.modifiers.length === 1 ? (p.modifiers[0] as Record<string, unknown> | null) : null;
  if (only && only.mod === "shell" && (part.type === "cylinder" || part.type === "cone") && Array.isArray(part.size)) {
    const s = part.size as number[];
    const rBot = part.type === "cone" ? (s[0] ?? 0.5) : (s[1] ?? s[0] ?? 0.5), h = part.type === "cone" ? (s[1] ?? 1) : (s[2] ?? 1);
    const rTop = part.type === "cone" ? Math.max(0.02, rBot * 0.35) : (s[0] ?? 0.5);
    const t = num(only.t, 0.004, Math.max(0.005, Math.min(rTop, rBot) * 0.9), 0.05);
    if (t <= 0.25 * Math.max(rTop, rBot)) {
      const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
      // A vessel (glass, cup, jar, bucket, tank...) keeps its floor and opens at the top; everything else is open at both ends.
      const vessel = part.role ? part.role === "vessel" : /glass|cup|mug|beaker|jar|bottle|bucket|pot\b|vase|bowl|tank|tumbler|vessel|flask|container|pail|basin|tub\b|kettle|can\b/i.test(`${part.id} ${part.group ?? ""} ${part.label ?? ""}`);
      const pts: [number, number][] = vessel
        ? [[0, r4(-h / 2)], [r4(rBot), r4(-h / 2)], [r4(rTop), r4(h / 2)], [r4(Math.max(0, rTop - t)), r4(h / 2)], [r4(Math.max(0, rBot - t)), r4(-h / 2 + t)], [0, r4(-h / 2 + t)]]
        : [[r4(Math.max(0, rBot - t)), r4(-h / 2)], [r4(rBot), r4(-h / 2)], [r4(rTop), r4(h / 2)], [r4(Math.max(0, rTop - t)), r4(h / 2)], [r4(Math.max(0, rBot - t)), r4(-h / 2)]];
      const ring: Scene3DPart = { ...part, type: "lathe", points: pts };
      noteRepair({ kind: "fixed", id: part.id, message: `"${part.id}": a thin shell of a ${part.type} was built as an exact ${vessel ? "vessel with a floor" : "open tube"} (lathe) so what is inside stays visible` });
      delete ring.size; delete ring.bevel; delete ring.noise;
      return ring;
    }
  }
  // Modifiers turn any primitive into an SDF solid (rounded, hollow, twisted, tapered...): the shape is the primitive, the placement stays on the part.
  if (Array.isArray(p.modifiers) && p.modifiers.length) {
    if(part.generator && part.vertices) {
      try {
        if(p.modifiers.length>12) throw Error("Too many modifiers");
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
        const placed: Scene3DPart = { ...part, type: "sdf", sdf: clean, base: { type: part.type, ...(part.size ? { size: part.size } : {}), ...(part.bevel !== undefined ? { bevel: part.bevel } : {}) }, modifiers: (p.modifiers as unknown[]).slice(0, 12).map((m) => cleanJson(m, 0)).filter((m): m is Record<string, unknown> => !!m && typeof m === "object") };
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

const PART_KEYS = ["id", "type", "group", "entity", "label", "desc", "parent", "level", "at", "span", "axis", "roll", "pivotAt", "pivotLocal", "attach", "seeThrough", "role", "up", "generator", "vertices", "faces", "holes", "svg", "stations", "sections", "bands", "arches", "caps", "crease", "mono", "steps", "code", "obj", "sag", "pointRefs", "link", "size", "points", "depth", "closed", "dir", "noise", "bevel", "sdf", "res", "smooth", "extent", "edit", "base", "modifiers", "pos", "rot", "quat", "scale", "material", "color", "shader", "from", "to", "speed", "phase", "anim"] as const;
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

const AUTHORING_KEYS = ["at", "span", "axis", "roll", "pivotAt", "attach"] as const;

/**
 * World-space authoring to parent-local: a child written where it really is (the knob on the door, the tail on the fuselage) keeps that
 * place and follows its parent from then on. Only numeric placement converts: anchors ("@door.front") already mean a place on the parent.
 * A pivot written in world space converts the same way.
 */
function worldToLocal(parts: Scene3DPart[]): Scene3DPart[] {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const quatOf = (p: Scene3DPart) => (p.quat && p.quat.length === 4 ? (p.quat as [number, number, number, number]) : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number]));
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  return parts.map((c) => {
    const P = c.parent ? byId.get(c.parent) : undefined;
    // Parts placed by anchors ("at", "span") are already placed on their parent; plain numbers convert, and so does an "axis".
    if (!P || !Array.isArray(c.pos) || c.at || c.span || (P.pos !== undefined && !Array.isArray(P.pos))) return c;
    // a parent with no pos sits at the origin; a parent turned by "axis" / "roll" carries its children with that turn once it resolves
    const pp = (Array.isArray(P.pos) ? P.pos : [0, 0, 0]) as number[], qp = orientedQuat(P), inv: [number, number, number, number] = [-qp[0], -qp[1], -qp[2], qp[3]];
    const toLocal = (v: number[]) => rotateVec(inv, [(v[0] ?? 0) - (pp[0] ?? 0), (v[1] ?? 0) - (pp[1] ?? 0), (v[2] ?? 0) - (pp[2] ?? 0)]).map(r6) as [number, number, number];
    const out: Scene3DPart = { ...c, pos: toLocal(c.pos as number[]) };
    if (c.quat || c.rot || P.quat || P.rot || P.axis !== undefined || P.roll) {
      const q = qMul(inv, quatOf(c));
      out.quat = [r6(q[0]), r6(q[1]), r6(q[2]), r6(q[3])];
      delete out.rot;
    }
    if (c.anim?.pivot && Array.isArray(c.anim.pivot)) out.anim = { ...c.anim, pivot: toLocal(c.anim.pivot as number[]) };
    // "axis" stays as written: attachments read it as a WORLD direction and express it in the parent's frame themselves
    return out;
  });
}

/**
 * A cone that is plainly a force or motion arrow (its role, id, group or label says arrow, force, lift, thrust, drag, weight, velocity...)
 * is only an arrowhead: it becomes a real arrow, tail and shaft behind the same tip, pointing the same way. Reported as fixed.
 */
const ARROWISH = /\b(arrow|force|lift|thrust|drag|weight|gravity|velocity|accel|vector|normal|tension|friction|momentum|reaction|push|pull|current|field|flow)\b/i;
const NOT_ARROW = /\b(nose|tip|radome|cone|exhaust|flame|plume|roof|spire|funnel|beak|tooth|horn|volcano|mountain|tree|hat|nozzle|cap)\b/i;
function arrowsFromCones(parts: Scene3DPart[]): Scene3DPart[] {
  return parts.map((p) => {
    if (p.type !== "cone" || p.shader) return p;
    const words = `${p.id} ${p.group ?? ""} ${p.label ?? ""}`.replace(/[-_]/g, " ");
    if (!ARROWISH.test(words) || NOT_ARROW.test(words)) return p;
    const r = Number(p.size?.[0] ?? 0.1), h = Number(p.size?.[1] ?? 0.3);
    if (!(r > 0 && h > 0) || r > 0.6) return p;
    const q = (p.quat && p.quat.length === 4 ? p.quat : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number])) as [number, number, number, number];
    const axis = rotateVec(q, [0, 1, 0]), c = (p.pos ?? [0, 0, 0]) as number[];
    const L = Math.max(h * 2.6, 0.5), tip = [0, 1, 2].map((i) => (c[i] ?? 0) + axis[i]! * (h / 2));
    noteRepair({ kind: "fixed", id: p.id, message: `"${p.id}" was only an arrowhead (a cone): it is now a full arrow with a shaft, same tip and direction` });
    const out: Scene3DPart = { ...p, type: "arrow", size: [Math.round(Math.max(0.012, r * 0.37) * 1e4) / 1e4], pos: tip.map((v, i) => Math.round((v - axis[i]! * L) * 1e5) / 1e5) as [number, number, number], dir: [0, Math.round(L * 1e4) / 1e4, 0] };
    return out;
  });
}

/** Resolve every part's attachments (anchors, spans, axes, roll, pivot references) into plain pos / quat / size. */
function attachAll(parts: Scene3DPart[]): Scene3DPart[] {
  const attach = new Map<string, Attachments>();
  for (const p of parts) {
    if (!(p.at || p.span || p.axis !== undefined || p.roll !== undefined || p.pivotAt)) continue;
    attach.set(p.id, { ...(p.at ? { at: p.at as Attachments["at"] } : {}), ...(p.span ? { span: p.span as Attachments["span"] } : {}), ...(p.axis !== undefined ? { axis: p.axis } : {}), ...(p.roll !== undefined ? { roll: p.roll } : {}), ...(p.pivotAt ? { pivotRef: p.pivotAt as Attachments["pivotRef"] } : {}) });
  }
  if (!attach.size) return parts;
  // Placed at another part's anchor = attached to it (how a person rigs a model): it becomes that part's child, so moving, exploding or
  // animating the base carries it along. Only when the part has no parent of its own and that would not make a cycle.
  const byId = new Map(parts.map((p) => [p.id, p]));
  const isAncestor = (maybe: string, of: string): boolean => {
    let cur = byId.get(of)?.parent, guard = 0;
    while (cur && guard++ < 64) { if (cur === maybe) return true; cur = byId.get(cur)?.parent; }
    return false;
  };
  const linked = parts.map((p) => {
    const atRef = typeof p.at === "string" ? p.at : p.at && typeof p.at === "object" && typeof (p.at as { at?: unknown }).at === "string" ? (p.at as { at: string }).at : "";
    const at = atRef ? /^@([\w-]+)/.exec(atRef.trim()) : null;
    const ref = at?.[1];
    if (!ref || p.parent || ref === p.id || !byId.has(ref) || isAncestor(p.id, ref) || p.attach === false) return p;
    const next = { ...p, parent: ref };
    byId.set(p.id, next);
    return next;
  });
  const resolved = resolveAttachments(linked, attach);
  for (const r of resolved.report) noteRepair({ kind: "lost", id: r.id, message: `${r.message} (placed at the origin instead)` });
  return resolved.parts.map(stripAuthoring);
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

/** A part's box in scene coordinates (its own box rotated and scaled). Null for shapes without a size-based box. */
function worldBox(p: Scene3DPart): { lo: number[]; hi: number[] } | null {
  // shapes whose extent only the renderer knows (generated meshes, OBJ text, SDF solids without a base) are not guessed
  if (p.type === "proc" || p.type === "obj" || (p.type === "sdf" && !p.base)) return null;
  const { c: off, h } = boxOf(p);
  const sc = Array.isArray(p.scale) ? p.scale : typeof p.scale === "number" ? [p.scale, p.scale, p.scale] : [1, 1, 1];
  const q = (p.quat && p.quat.length === 4 ? p.quat : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number])) as [number, number, number, number];
  const ext = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const col = rotateVec(q, [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0]);
    for (let j = 0; j < 3; j++) ext[j]! += Math.abs(col[j]!) * Math.abs(h[k]! * (sc[k] ?? 1));
  }
  const o = rotateVec(q, [off[0] * (sc[0] ?? 1), off[1] * (sc[1] ?? 1), off[2] * (sc[2] ?? 1)]), p0 = (p.pos ?? [0, 0, 0]) as number[];
  const c = [p0[0]! + o[0]!, p0[1]! + o[1]!, p0[2]! + o[2]!];
  return { lo: [0, 1, 2].map((j) => c[j]! - ext[j]!), hi: [0, 1, 2].map((j) => c[j]! + ext[j]!) };
}

/**
 * A moving assembly takes what is fixed to it. A track that moves a car (or a group "car") would leave its wheels, fan and thrusters
 * behind when the author forgot to parent them. Parts that sit within the moving assembly's box, are smaller than it, have no parent
 * and no motion of their own are attached to it, so the whole vehicle moves as one. The ground, ramps, roads (ribbons) and planes are
 * never picked up. Reported as a fix.
 */
function attachRiders(parts: Scene3DPart[], tl: Scene3DTimeline): Scene3DPart[] {
  const SPECIAL = new Set(["camera", "sky", "stars", "ground", "clouds"]);
  // movers: keyframed tracks, and parts that swing on a hinge (a door, a lid, a lever): what is mounted on them must move with them
  const swingers = parts.filter((p) => p.anim && p.anim.type === "swing" && !p.anim.inherited && !p.parent).map((p) => ({ target: p.id, keys: [], swing: true }) as unknown as Scene3DTimeline["tracks"][number]);
  // a linked part (a muscle, a connecting rod) is driven by its two anchors: it never carries riders, and never becomes one
  const linked = new Set(parts.filter((p) => p.link).map((p) => p.id));
  const movers = [...tl.tracks.filter((t) => !SPECIAL.has(t.target) && !linked.has(t.target) && (t.path || (t.keys ?? []).some((k) => k.pos || k.rot || k.along !== undefined || k.scale !== undefined))), ...swingers];
  if (!movers.length) return parts;
  const out = parts.map((p) => ({ ...p }));
  const membersOf = (target: string) => {
    const ids = new Set(out.filter((p) => p.id === target || p.group === target).map((p) => p.id));
    for (let grew = true; grew;) { grew = false; for (const p of out) if (p.parent && ids.has(p.parent) && !ids.has(p.id)) { ids.add(p.id); grew = true; } }
    return ids;
  };
  const moving = new Set<string>();
  const sets = movers.map((t) => { const ids = membersOf(t.target); ids.forEach((i) => moving.add(i)); return { t, ids }; });
  // anything another track MOVES keeps its own motion (a track that only fades a part, like a jet plume, still lets it ride along)
  const targeted = new Set(movers.flatMap((t) => out.filter((p) => p.id === t.target || p.group === t.target).map((p) => p.id)));
  // a part with its own track that only turns, scales or fades in place (landing gear retracting, a flap deflecting) still rides its
  // body: its own motion then happens in the body's frame. Only parts that travel on their own (pos keys, a path) stay independent.
  const travels = new Set(tl.tracks.filter((t) => t.path || (t.keys ?? []).some((k) => k.pos || k.along !== undefined)).flatMap((t) => out.filter((p) => p.id === t.target || p.group === t.target).map((p) => p.id)));
  const byIdR = new Map(out.map((q) => [q.id, q]));
  const vol = (b: { lo: number[]; hi: number[] }) => [0, 1, 2].reduce((v, j) => v * Math.max(1e-6, b.hi[j]! - b.lo[j]!), 1);
  for (const { t, ids } of sets) {
    if(t.scope) continue; // explicit motion selections never infer extra riders
    const picked: string[] = [];
    // in rounds until nothing new attaches: what is mounted on a rider rides too (an engine on the wing on the fuselage)
    for (let round = 0; round < 6; round++) {
      const members = out.filter((p) => ids.has(p.id));
      const boxes = members.map((m) => ({ m, b: worldBox(m) })).filter((x): x is { m: Scene3DPart; b: { lo: number[]; hi: number[] } } => x.b !== null);
      if (!boxes.length) break;
      const lo = [0, 1, 2].map((j) => Math.min(...boxes.map((x) => x.b.lo[j]!))), hi = [0, 1, 2].map((j) => Math.max(...boxes.map((x) => x.b.hi[j]!)));
      const size = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
      const pad = [0, 1, 2].map((j) => 0.1 * (hi[j]! - lo[j]!) + 0.02 * size);
      const root = boxes.slice().sort((a, b) => vol(b.b) - vol(a.b))[0]!.m;
      const atJoint = !!root.parent;
      const eps = 0.02 * size;
      let added = 0;
      for (const p of out) {
        if (p.entity || root.entity || ids.has(p.id) || (moving.has(p.id) && !targeted.has(p.id)) || travels.has(p.id) || p.parent || p.link || p.anim && p.anim.type !== "spin" || p.type === "ribbon" || p.type === "plane" || p.role === "ground") continue;
        if (round === 0 && targeted.has(p.id) && !ids.has(p.id) && p.id === t.target) continue;
        const b = worldBox(p);
        if (!b) continue;
        // a body moving through the world (a vehicle root, no parent) carries everything mounted on it that is smaller than itself (wings
        // ride the fuselage); a part turning at a joint (it has a parent: a limb, a lid) carries only clearly smaller things, so a
        // neighbouring bone or panel of similar size never rides it
        if (Math.max(b.hi[0]! - b.lo[0]!, b.hi[1]! - b.lo[1]!, b.hi[2]! - b.lo[2]!) > (atJoint ? 0.6 : 0.95) * size) continue;
        const c = [0, 1, 2].map((j) => (b.lo[j]! + b.hi[j]!) / 2);
        const inside = round === 0 && c.every((v, j) => v >= lo[j]! - pad[j]! && v <= hi[j]! + pad[j]!);
        // what it touches: the member whose box meets it (its true mount: the engine's wing, not the fuselage)
        const touching = boxes.filter((x) => [0, 1, 2].every((j) => b.lo[j]! <= x.b.hi[j]! + eps && b.hi[j]! >= x.b.lo[j]! - eps)).sort((x, y) => vol(x.b) - vol(y.b));
        const mounted = touching.length > 0 && vol(b) < 0.25 * vol({ lo, hi });
        // a swinging part (door, lid, lever) only takes small things mounted on its surface: never a body it merely overlaps (hips at a leg)
        if ((t as { swing?: boolean }).swing ? !mounted : !inside && !mounted) continue;
        const carrier = touching[0]?.m ?? root;
        // never a cycle: the part must not already be an ancestor of what it would ride
        { let cur: string | undefined = carrier.id, guard = 0, cyc = false; while (cur && guard++ < 64) { if (cur === p.id) { cyc = true; break; } cur = byIdR.get(cur)?.parent; } if (cyc) continue; }
        p.parent = carrier.id;
        p.level = (carrier.level ?? 0) + 1;
        moving.add(p.id); ids.add(p.id); picked.push(p.id); added++;
      }
      if (!added) break;
    }
    if (picked.length) noteRepair({ kind: "fixed", id: t.target, message: `${picked.slice(0, 6).join(", ")}${picked.length > 6 ? ` and ${picked.length - 6} more` : ""} sat on the moving "${t.target}" without being attached; they now move with it` });
  }
  return out;
}

/** Ids and groups the timeline and the steps refer to by name. */
/**
 * Floating islands: a small group of details that touches nothing (an exhaust and its cap hovering over the hood, a badge off the
 * door) is moved, as one piece, onto the part it belongs to: the smallest move that makes them touch. Parts are "connected" when their
 * boxes touch, so wheels joined through axles are never moved; parts whose shape cannot be boxed count as touching everything. Anything
 * that moves, arrows, flames and deliberate gaps (orbits, far labels) are left alone.
 */
function snapDetails(parts: Scene3DPart[], moving: Set<string>): Scene3DPart[] {
  if (parts.length < 3 || parts.length > 160) return parts;
  const boxes = parts.map((p) => worldBox(p));
  if (boxes.some((b) => !b)) return parts; // an unmeasurable shape could be what holds an island: do not guess
  const n = parts.length, root = parts.map((_, k) => k);
  const find = (k: number): number => (root[k] === k ? k : (root[k] = find(root[k]!)));
  const touch = (a: { lo: number[]; hi: number[] }, b: { lo: number[]; hi: number[] }, e = 0.02) => [0, 1, 2].every((k) => a.lo[k]! <= b.hi[k]! + e && b.lo[k]! <= a.hi[k]! + e);
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (touch(boxes[a]!, boxes[b]!)) root[find(a)] = find(b);
  const vol = (b: { lo: number[]; hi: number[] }) => [0, 1, 2].reduce((v, k) => v * Math.max(1e-6, b.hi[k]! - b.lo[k]!), 1);
  const comps = new Map<number, number[]>();
  for (let k = 0; k < n; k++) comps.set(find(k), [...(comps.get(find(k)) ?? []), k]);
  if (comps.size < 2) return parts;
  const mainRoot = find(boxes.map((b, k) => [vol(b!), k] as const).sort((x, y) => y[0] - x[0])[0]![1]);
  const index = new Map(parts.map((p, k) => [p.id, k]));
  const shift = new Map<number, number[]>();
  for (const [r, members] of comps) {
    if (r === mainRoot) continue;
    if (members.some((k) => { const p = parts[k]!; return p.entity || p.role === "ground" || p.anim || moving.has(p.id) || moving.has(p.group ?? "") || p.type === "arrow" || p.shader || p.type === "plane"; })) continue;
    const anchor = members.map((k) => parts[k]!).find((p) => p.parent && index.has(p.parent) && find(index.get(p.parent)!) !== r);
    if (!anchor) continue;
    const pb = boxes[index.get(anchor.parent!)!]!, ib = { lo: [0, 1, 2].map((k) => Math.min(...members.map((m) => boxes[m]!.lo[k]!))), hi: [0, 1, 2].map((k) => Math.max(...members.map((m) => boxes[m]!.hi[k]!))) };
    const sizeP = Math.max(...[0, 1, 2].map((k) => pb.hi[k]! - pb.lo[k]!)), sizeI = Math.max(...[0, 1, 2].map((k) => ib.hi[k]! - ib.lo[k]!));
    if (sizeI > sizeP * 0.5) continue;
    const sep = [0, 1, 2].map((k) => (pb.lo[k]! > ib.hi[k]! ? pb.lo[k]! - ib.hi[k]! : ib.lo[k]! > pb.hi[k]! ? -(ib.lo[k]! - pb.hi[k]!) : 0));
    const gap = Math.hypot(sep[0]!, sep[1]!, sep[2]!);
    if (gap < 1e-3 || gap > sizeP * 0.25) continue;
    const d = sep.map((v) => (v === 0 ? 0 : v + Math.sign(v) * Math.min(0.01, sizeI * 0.05)));
    for (const m of members) shift.set(m, d);
    noteRepair({ kind: "fixed", id: anchor.id, message: `${members.map((m) => `"${parts[m]!.id}"`).join(", ")} floated ${gap.toFixed(2)} away from "${anchor.parent}", touching nothing: moved onto it` });
  }
  if (!shift.size) return parts;
  return parts.map((p, k) => { const d = shift.get(k); if (!d || !Array.isArray(p.pos)) return p; const c = p.pos as number[]; return { ...p, pos: [c[0]! + d[0]!, c[1]! + d[1]!, c[2]! + d[2]!].map((v) => Math.round(v * 1e5) / 1e5) as [number, number, number] }; });
}

/**
 * Symmetry completion. A part that is clearly ONE SIDE of a pair (its name says left/right, l/r, fl/fr/rl/rr, port/starboard, or the plan
 * declares a mirror axis and it is a wheel, wing, leg, arm, door, mirror, light, fin, engine...) whose twin is missing gets its exact
 * mirror image, with its children. A twin counts as present when any part of the same shape and size sits at the mirrored position,
 * whatever it is called (a mirror op names copies its own way). Builds only what is provably missing; reported as fixed.
 */
const SIDE_SWAP: Record<string, string> = { left: "right", right: "left", l: "r", r: "l", port: "starboard", starboard: "port", fl: "fr", fr: "fl", rl: "rr", rr: "rl", bl: "br", br: "bl", ml: "mr", mr: "ml", lf: "rf", rf: "lf", lr: "rr", lb: "rb", rb: "lb" };
const PAIRED = /\b(wheel|wheels|tyre|tire|wing|wings|leg|legs|arm|arms|door|doors|mirror|headlight|light|lamp|fin|fins|engine|engines|nacelle|intake|ear|eye|hand|foot|feet|shoulder|hip|knee|elbow|track|ski|pontoon|float|stabiliser|stabilizer|aileron|flap|rudder)\b/i;
function completeSymmetry(parts: Scene3DPart[], plan: unknown): Scene3DPart[] {
  if (parts.length < 2 || parts.length >= MAX_PARTS) return parts;
  const planAxis = plan && typeof plan === "object" ? String((plan as { symmetry?: unknown }).symmetry ?? "").toLowerCase().match(/\b([xyz])\b/)?.[1] : undefined;
  const tokens = (id: string) => id.toLowerCase().split(/[-_]/);
  const sideOf = (id: string) => tokens(id).some((t) => SIDE_SWAP[t]);
  const swapName = (id: string) => id.split(/([-_])/).map((t) => SIDE_SWAP[t.toLowerCase()] ?? t).join("");
  const byId = new Map(parts.map((p) => [p.id, p]));
  const kids = new Map<string, Scene3DPart[]>();
  for (const p of parts) if (p.parent) kids.set(p.parent, [...(kids.get(p.parent) ?? []), p]);
  const pos = (p: Scene3DPart) => (Array.isArray(p.pos) ? (p.pos as number[]) : [0, 0, 0]);
  const size = Math.max(...[0, 1, 2].map((k) => { const v = parts.map((p) => pos(p)[k]!); return Math.max(...v) - Math.min(...v); }), 0.1);
  const extent = (k: number) => { const v = parts.map((p) => pos(p)[k]!); return Math.max(...v) - Math.min(...v); };
  const lateral = extent(0) >= extent(2) ? 2 : 0;
  const same = (a: Scene3DPart, b: Scene3DPart) => a.type === b.type && JSON.stringify(a.size ?? null) === JSON.stringify(b.size ?? null);
  const added: Scene3DPart[] = [], notes: string[] = [];
  const taken = new Set(parts.map((p) => p.id));
  for (const p of parts) {
    // roots of a side only (a child of a sided part is copied with it)
    if (p.parent && (sideOf(p.parent) || PAIRED.test(`${byId.get(p.parent)?.id ?? ""} ${byId.get(p.parent)?.group ?? ""}`))) continue;
    const sided = sideOf(p.id), paired = !!planAxis && PAIRED.test(`${p.id} ${p.group ?? ""} ${p.label ?? ""}`.replace(/[-_]/g, " "));
    if (!sided && !paired) continue;
    if (p.anim && p.anim.type !== "spin") continue;
    // the mirror plane is the OBJECT's (the centre of the assembly this part belongs to), never the scene's: two tables side by side
    // each have their own. A loose part with no parent is not one side of anything.
    if (!p.parent) continue;
    let top = p, guard = 0;
    while (top.parent && byId.get(top.parent) && guard++ < 64) top = byId.get(top.parent)!;
    const members = parts.filter((q) => { let c: Scene3DPart | undefined = q, g2 = 0; while (c && c.parent && g2++ < 64) c = byId.get(c.parent); return (c ?? q).id === top.id; });
    const centre = [0, 1, 2].map((k) => { const v = members.map((q) => pos(q)[k]!); return (Math.min(...v) + Math.max(...v)) / 2; });
    const P = pos(p);
    // left/right pairs mirror across the LATERAL axis: the horizontal axis across the object's length (z for a car or plane along x)
    const k = planAxis ? { x: 0, y: 1, z: 2 }[planAxis as "x" | "y" | "z"] : lateral;
    const off = P[k]! - centre[k]!;
    if (Math.abs(off) < 0.04 * size) continue; // on the plane of symmetry: its own twin
    const mirrorPos = P.slice(); mirrorPos[k] = 2 * centre[k]! - P[k]!;
    const tol = 0.03 * size + 0.01;
    const swapped = sided ? swapName(p.id) : "";
    const unsided = sided ? p.id.split(/([-_])/).filter((seg) => !SIDE_SWAP[seg.toLowerCase()]).join("").replace(/^[-_]+|[-_]+$/g, "").replace(/[-_]{2,}/g, "-") : "";
    const exists = parts.concat(added).some((o) => {
      if (o === p || !same(o, p)) return false;
      if (Math.hypot(...[0, 1, 2].map((j) => pos(o)[j]! - mirrorPos[j]!)) < tol) return true;
      // An opposite-sided counterpart already exists on the other side of the plane (even if phased 180 deg, like bicycle cranks or walking limbs).
      if (sided && (o.id === swapped || (unsided && o.id === unsided))) {
        const oOff = pos(o)[k]! - centre[k]!;
        if (oOff * off < 0) return true;
      }
      return false;
    });
    if (exists) continue;
    const reflect = (q: Scene3DPart, nid: string, parent?: string): Scene3DPart => {
      const qp = pos(q).slice(); qp[k] = 2 * centre[k]! - qp[k]!;
      const qq = (q.quat && q.quat.length === 4 ? q.quat : eulerToQuat((q.rot ?? [0, 0, 0]) as [number, number, number])) as [number, number, number, number];
      const rq: [number, number, number, number] = [k === 0 ? qq[0] : -qq[0], k === 1 ? qq[1] : -qq[1], k === 2 ? qq[2] : -qq[2], qq[3]];
      const sc = Array.isArray(q.scale) ? [...(q.scale as number[])] : typeof q.scale === "number" ? [q.scale, q.scale, q.scale] : [1, 1, 1];
      sc[k] = -(sc[k] ?? 1);
      const out: Scene3DPart = { ...q, id: nid, pos: qp.map((v) => Math.round(v * 1e5) / 1e5) as [number, number, number], quat: rq.map((v) => Math.round(v * 1e5) / 1e5) as [number, number, number, number], scale: sc as [number, number, number] };
      delete out.rot; delete out.label;
      if (parent !== undefined) out.parent = parent;
      if (q.anim?.pivot) { const pv = (q.anim.pivot as number[]).slice(); pv[k] = 2 * centre[k]! - pv[k]!; out.anim = { ...q.anim, pivot: pv as [number, number, number] }; }
      return out;
    };
    const unique = (base: string) => { let id = base, n = 2; while (taken.has(id)) id = `${base}-${n++}`; taken.add(id); return id; };
    const twinId = unique(sided ? swapName(p.id) : `${p.id}-mirror`);
    const twinParent = p.parent && byId.has(swapName(p.parent)) ? swapName(p.parent) : p.parent;
    added.push(reflect(p, twinId, twinParent));
    const walk = (src: Scene3DPart, dst: string) => { for (const c of kids.get(src.id) ?? []) { const cid = unique(sideOf(c.id) ? swapName(c.id) : `${c.id}-mirror`); added.push(reflect(c, cid, dst)); walk(c, cid); } };
    walk(p, twinId);
    notes.push(`"${p.id}" had no mirror twin: added "${twinId}" (mirrored across ${"xyz"[k]})`);
    if (parts.length + added.length >= MAX_PARTS) break;
  }
  if (!added.length) return parts;
  noteRepair({ kind: "fixed", message: notes.slice(0, 6).join("; ") + (notes.length > 6 ? `; and ${notes.length - 6} more` : "") });
  return [...parts, ...added];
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

function referencedIds(raw: Record<string, unknown>): Set<string> {
  const out = new Set<string>();
  const tl = raw.timeline as { tracks?: Array<{ target?: unknown }> } | undefined;
  for (const t of Array.isArray(tl?.tracks) ? tl!.tracks : []) if (typeof t?.target === "string") out.add(slug(t.target));
  for (const st of Array.isArray(raw.steps) ? (raw.steps as Array<{ focus?: unknown }>) : []) for (const f of Array.isArray(st?.focus) ? st.focus : [st?.focus]) if (typeof f === "string") out.add(slug(f));
  return out;
}

/** Copies that landed exactly on an existing part (a mirror of parts already on both sides) are dropped: same type, size, place and look. */
function dropDuplicates(parts: Scene3DPart[], referenced: Set<string> = new Set()): Scene3DPart[] {
  // Everything that defines the part except who it is: same shape, size, profile, place, turn and look.
  const key = (p: Scene3DPart) => { const { id: _i, group: _g, label: _l, desc: _d, parent: _p, level: _v, ...rest } = p; return JSON.stringify(rest, (k, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v)); };
  const seen = new Map<string, string>(), out: Scene3DPart[] = [], keptFor = new Map<string, string>();
  for (const p of parts) {
    // a part that is named by the timeline or a step (a particle with its own track) is never merged away
    if (p.label || p.anim || referenced.has(p.id) || (p.group && referenced.has(p.group))) { out.push(p); continue; }
    const k = key(p), first = seen.get(k);
    if (first) { keptFor.set(p.id, first); continue; }
    seen.set(k, p.id);
    out.push(p);
  }
  if (!keptFor.size) return parts;
  const dropped = [...keptFor.keys()];
  noteRepair({ kind: "fixed", message: `${dropped.length} part${dropped.length === 1 ? "" : "s"} (${dropped.slice(0, 4).join(", ")}) landed exactly on existing parts (a mirror or copy of parts already there) and were removed` });
  // children of a removed copy hang on the part it duplicated
  return out.map((p) => (p.parent && keptFor.has(p.parent) ? { ...p, parent: keptFor.get(p.parent) } : p));
}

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
  try {
    const raw = (typeof input === "string" ? JSON.parse(input) : input) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

    const asset = raw.asset !== undefined ? predictAsset(raw.asset) : undefined;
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
    // "space":"world" (how a modeller works: Blender's "parent, keep transform"): every number is where the part really is in the world;
    // "parent" only says what moves with what. Converted here to the parent's frame, so the rest of the pipeline is unchanged.
    // "space":"world" says it; when the scene does not say, the frame the model meant is MEASURED: the reading in which children touch their
    // parents wins (models write either way, and the wrong reading puts a forearm under the floor or a radius above the shoulder)
    // only a freshly authored scene is inferred: a stored graph or an already-resolved scene is in a settled frame
    // (a stored graph is already parent-local: converting it again would move every child by its parent's offset a second time)
    const fresh = !graphIn && !madeParts.some((q) => q.level !== undefined);
    const framed = fresh ? resolveAuthoredFrames(madeParts, raw.space === "world" ? "world" : raw.space === "local" ? "local" : undefined) : null;
    // ops are read in world frames only when the scene's own children were (a recipe's parts follow the recipe's own "space")
    const userWorld = raw.space === "world" || (framed?.prior === "world" && framed.converted > 0);
    const userParts = framed ? framed.parts : madeParts;
    if (framed?.flipped.length) noteRepair({ kind: "fixed", id: framed.flipped[0], message: `${framed.flipped.slice(0, 6).map((id) => `"${id}"`).join(", ")}${framed.flipped.length > 6 ? ` and ${framed.flipped.length - 6} more` : ""} ${framed.flipped.length > 1 ? "were" : "was"} written as ${framed.prior === "world" ? "an offset from the parent" : "a world position"}, unlike the rest of the scene: read that way so ${framed.flipped.length > 1 ? "they sit" : "it sits"} on ${framed.flipped.length > 1 ? "their parents" : "its parent"}` });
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
    const recipeParts = (recipe as { space?: string } | undefined)?.space === "world" ? worldToLocal(recipeMade) : recipeMade;
    const uniqueParts = (list: Scene3DPart[]): Scene3DPart[] => {
      const seen = new Set<string>();
      return list.map((p) => {
        let id = p.id, k = 1;
        while (seen.has(id)) id = `${p.id}-${++k}`;
        seen.add(id);
        if (id !== p.id) noteRepair({ kind: "fixed", id, message: `two parts were both called "${p.id}": the second is now "${id}"` });
        return id === p.id ? p : { ...p, id };
      });
    };
    const preOps = uniqueParts([...recipeParts, ...userParts]);
    const allOps = [...(recipe?.ops ?? []), ...rawOps];
    // 1. attachments (anchors, spans, axes) become plain numbers, 2. ops expand and combine (copying whole subtrees),
    // 3. local transforms compose into world transforms, 4. motion axes and rigid-body motion inheritance.
    // A scene that went through normalisation already (its children carry a computed level and no authoring graph came with it) is in world
    // space: composing parent transforms again would move every child twice. Only scenes being authored are resolved.
    const alreadyResolved = !graphIn && preOps.some((q) => q.parent && q.level !== undefined) && !preOps.some((q) => q.at || q.span || q.axis !== undefined || q.pivotAt);
    // An authored scene is rebuilt from its stored graph (rounded parts) on the next pass: build from the same rounded parts now, so the
    // second pass computes from identical numbers (idempotence to the last digit).
    const storesGraph = !alreadyResolved && (allOps.length > 0 || preOps.some((q) => q.parent || q.at || q.span || q.axis !== undefined || q.roll !== undefined || q.pivotAt));
    const attached = alreadyResolved ? preOps : attachAll(storesGraph ? preOps.map(canonPart) : preOps);
    const compose = (list: Scene3DPart[]) => (alreadyResolved ? list : resolveHierarchy(list));
    // Ops on a world-space scene (a recipe or parts written in world coordinates) place copies in world frames; the stored graph says so.
    const worldOps = !alreadyResolved && (userWorld || (recipe as { space?: string } | undefined)?.space === "world" || graphIn?.world === true);
    const composed = resolveOwnership(compose(uniqueParts(applyOps(attached, allOps, { resolved: alreadyResolved, makePart, world: worldOps }).slice(0, MAX_PARTS))));
    const rawTl = raw.timeline ?? (recipe as { timeline?: unknown } | undefined)?.timeline;
    const tlTargets = new Set<string>(((rawTl as { tracks?: Array<{ target?: unknown }> } | undefined)?.tracks ?? []).map((t) => (typeof t?.target === "string" ? slug(t.target) : "")).filter(Boolean));
    const rig = normalizeRig(raw.rig ?? (recipe as { rig?: unknown } | undefined)?.rig);
    const parts = finishMotion(alreadyResolved, fixRotors(applyRig(dropDuplicates(alreadyResolved ? composed : resolveLinks(snapDetails(arrowsFromCones(completeSymmetry(composed, raw.plan)), tlTargets)), referencedIds(raw)), rig))).map(stripAuthoring).map(canonPart);
    const authoredOps = allOps.slice(0, 40).map((o) => cleanJson(o, 0)).filter((o): o is Record<string, unknown> => !!o && typeof o === "object" && !Array.isArray(o));
    if (!alreadyResolved && (authoredOps.length || preOps.some((q) => q.parent || q.at || q.span || q.axis !== undefined || q.roll !== undefined || q.pivotAt))) spec.graph = { parts: preOps.map(canonPart), ops: authoredOps, ...(worldOps ? { world: true } : {}) };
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
    if (spec.parts?.length && !alreadyResolved && !raw.drivers && (tl || spec.parts.some((p) => p.anim?.type === "swing"))) spec.parts = attachRiders(spec.parts, tl ?? ({ duration: 0, tracks: [] } as unknown as Scene3DTimeline));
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
    if (JSON.stringify(ordered).length > SCENE_MAX_CHARS) { delete ordered.graph; if (JSON.stringify(ordered).length > SCENE_MAX_CHARS) return null; }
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

/**
 * A verified catalogue model as a PATTERN for the modeler: how such a thing is rigged (the root, what attaches where, in what order) and
 * proportioned, as compact world-space lines (one per group; repeats counted). The modeler builds its own model procedurally from it.
 * Only recipes (built from the same parts language); simulations and engine-drawn assets are not patterns.
 */
/** Built-in models tested to build right every time; when the subject names one exactly, the modeler uses it instead of rebuilding it. */
export const VERIFIED_MODELS = ["jet-engine", "heart", "falcon-9", "tesla-roadster", "fighter-jet", "bullet-train", "human-arm", "bicycle", "brain", "neuron", "mitochondria"] as const;

/**
 * The verified model a subject names exactly ("jet engine", "turbofan", "human heart", "Falcon 9"), or undefined. Exact names and aliases
 * only (longest phrase first), never a loose guess: "a car engine" must not become a car body.
 */
export function verifiedModel(subject: string): string | undefined {
  const words = slug(subject).split("-").filter(Boolean);
  for (let n = Math.min(3, words.length); n >= 1; n--) for (let i = 0; i + n <= words.length; i++) {
    const k = words.slice(i, i + n).join("-"), c = SCENE3D_ASSETS[k] ? k : ASSET_ALIASES[k];
    if (c && (VERIFIED_MODELS as readonly string[]).includes(c)) return c;
  }
  return undefined;
}

/** Words in a question that switch on a verified model's options (the ramp stunt, the X-ray view). */
const PARAM_CUES: Record<string, Record<string, RegExp>> = {
  "tesla-roadster": { ramp: /\b(ramp|stunt|flip|upside|loop|half-?pipe)\b/i, xray: /\b(x-?ray|inside|internal|internals|battery|motors?|suspension|chassis|under the (skin|body))\b/i },
};

/** The modeler's instruction when a verified model exists: use the asset, write the title, labels and steps around its groups. */
export function verifiedModelNote(id: string, question = ""): string {
  const a = SCENE3D_ASSETS[id];
  const cues = PARAM_CUES[id], on = cues ? Object.keys(cues).filter((k) => cues[k]!.test(question)) : [];
  if (on.length) return `VERIFIED MODEL: a tested "${id}" model exists (${a?.summary ?? ""}). USE IT, do not rebuild it from parts: {"asset":"${id}","params":{${on.map((k) => `"${k}":true`).join(",")}},"title":"..."${on.includes("ramp") ? "}. Leave \"steps\" out: the model brings narration timed to its own motion." : `,"labels":"all","steps":[3 to 5 narrated steps whose focus is from: ${(a?.groups ?? []).join(", ")}]}.`} Only if the question names something it lacks, add those few parts in "parts" (world space, attached to what carries them).`;
  return `VERIFIED MODEL: a tested "${id}" model exists (${a?.summary ?? ""}). USE IT, do not rebuild it from parts: {"asset":"${id}",${a?.params ? `"params":${a.params} (set only what the question asks for),` : ""}"title":"...","labels":"all","steps":[3 to 5 narrated steps whose focus is from: ${(a?.groups ?? []).join(", ")}]}. Only if the question names something it lacks, add those few parts in "parts" (world space, attached to what carries them).`;
}

export function rigPattern(subject: string): string | undefined {
  const words = slug(subject).split("-").filter(Boolean);
  let id: string | undefined;
  const isRecipe = (c: string | undefined) => !!c && !!SCENE3D_ASSETS[c]?.recipe;
  // exact names and aliases first, longest phrase first ("human arm" is the arm, not a person); then word-by-word guesses
  for (let n = Math.min(3, words.length); n >= 1 && !id; n--) for (let i = 0; i + n <= words.length && !id; i++) { const k = words.slice(i, i + n).join("-"), c = SCENE3D_ASSETS[k] ? k : ASSET_ALIASES[k]; if (isRecipe(c)) id = c; }
  for (let n = Math.min(3, words.length); n >= 1 && !id; n--) for (let i = 0; i + n <= words.length && !id; i++) { const c = predictAsset(words.slice(i, i + n).join("-")); if (isRecipe(c)) id = c; }
  if (!id) return undefined;
  const spec = normalizeScene3D({ asset: id });
  const parts = spec?.parts ?? [];
  if (!parts.length) return undefined;
  const r = (v: unknown) => (Array.isArray(v) ? `[${(v as number[]).map((x) => +Number(x).toFixed(2)).join(",")}]` : "");
  const groups = new Map<string, Scene3DPart[]>();
  // small rigs list every part (each joint matters); larger ones one line per group
  for (const p of parts) { const key = parts.length <= 14 ? p.id : p.group ?? p.id; groups.set(key, [...(groups.get(key) ?? []), p]); }
  const lines: string[] = [];
  for (const [g, list] of groups) {
    const p = list[0]!;
    const lk = p.link && !Array.isArray(p.link) ? (p.link as { a: { id: string }; b: { id: string }; bulge?: boolean }) : null;
    lines.push(`${g}${list.length > 1 ? ` x${list.length}` : ""}: ${p.type}${lk ? ` LINK ${lk.a.id} -> ${lk.b.id}${lk.bulge ? " (bulge)" : ""}` : p.parent ? ` on ${p.parent}` : " (root)"} at ${r(p.pos)}${p.size ? ` size ${r(p.size)}` : ""}${p.pivotLocal ? ` hinge pivot ${r(p.pivotLocal)}` : ""}${p.type === "loft" && p.stations ? ` stations ${p.stations.length}` : ""}`);
    if (lines.length >= 28) break;
  }
  const motion = spec?.timeline?.tracks?.length ? `\nmotion: ${spec.timeline.tracks.map((t) => `${t.target} ${(t.keys ?? []).map((k) => (k.rot ? `rot ${r(k.rot)}` : k.pos ? `pos ${r(k.pos)}` : "")).filter(Boolean).slice(0, 3).join(" -> ")}`).join("; ")}` : "";
  return `PATTERN (a verified ${id} rig, world space, y up, metres-ish: follow its structure and proportions, build your own for this request):\n${lines.join("\n")}${motion}`;
}

/**
 * A request that pins a hinge or pivot to the origin ("hinge at local origin", "pivot at the origin") is an acceptance criterion, not a
 * suggestion: models tend to stand the object on a floor, which moves the pivot up by half its height. The finished scene is moved as a
 * whole (parts, pivots, path waypoints, camera keys and the authoring graph's roots, so later edits keep it) until that pivot point is
 * exactly (0,0,0). Returns the move made, or null when nothing was asked or it is already there.
 */
export function honourRequestedOrigin(spec: Scene3DSpec, request: string | undefined): { spec: Scene3DSpec; moved: number[] } | null {
  if (!request || !spec.parts?.length) return null;
  const asks = /\b(hinge|hinged|pivot|pivots|axle|joint)\b[^.;]{0,60}?\b(at|on|about|through)\s+(the\s+)?(local\s+|world\s+)?origin\b|\b(at|on|about)\s+(the\s+)?(local\s+)?origin\b[^.;]{0,30}?\b(hinge|pivot)\b|\b(hinge|pivot)\b[^.;]{0,30}?\(0\s*,\s*0\s*,\s*0\)/i.test(request);
  if (!asks) return null;
  const quatOf = (p: Scene3DPart) => (p.quat && p.quat.length === 4 ? p.quat : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number])) as [number, number, number, number];
  let P: number[] | undefined;
  const hinged = spec.parts.find((p) => Array.isArray(p.pivotLocal) && Array.isArray(p.pos));
  if (hinged) { const o = rotateVec(quatOf(hinged), hinged.pivotLocal as [number, number, number]); P = [0, 1, 2].map((k) => (hinged.pos as number[])[k]! + o[k]!); }
  else { const a = spec.parts.find((p) => p.anim && !p.anim.inherited && (p.anim.type === "swing" || p.anim.type === "spin") && Array.isArray(p.anim.pivot)); if (a) P = (a.anim!.pivot as number[]).slice(0, 3); }
  if (!P || Math.hypot(P[0]!, P[1]!, P[2]!) < 1e-3) return null;
  const d = P.map((v) => -v);
  const mv = (v: unknown) => (Array.isArray(v) && v.length >= 3 && v.every((x) => typeof x === "number") ? (v as number[]).map((x, k) => (k < 3 ? Math.round((x + d[k]!) * 1e5) / 1e5 : x)) : v);
  const out: Scene3DSpec = { ...spec, parts: spec.parts.map((p) => ({ ...p, ...(Array.isArray(p.pos) ? { pos: mv(p.pos) as [number, number, number] } : {}), ...(p.anim?.pivot ? { anim: { ...p.anim, pivot: mv(p.anim.pivot) as [number, number, number] } } : {}) })) };
  if (spec.timeline?.tracks?.length) out.timeline = { ...spec.timeline, tracks: spec.timeline.tracks.map((t) => ({ ...t, ...(Array.isArray(t.path) ? { path: (t.path as unknown[]).map(mv) as typeof t.path } : {}), ...(t.target === "camera" && t.keys ? { keys: t.keys.map((k) => ({ ...k, ...(k.pos ? { pos: mv(k.pos) as [number, number, number] } : {}) })) } : {}) })) };
  const g = spec.graph as { parts?: Scene3DPart[]; ops?: unknown[] } | undefined;
  if (g?.parts) out.graph = { ...g, parts: g.parts.map((p) => (p.parent || !Array.isArray(p.pos) ? p : { ...p, pos: mv(p.pos) as [number, number, number] })) } as typeof spec.graph;
  return { spec: out, moved: d.map((v) => Math.round(v * 1e4) / 1e4) };
}

/**
 * A clean stage (transparent background, no floor) unless the request asks for a place. Removes floors, ground slabs and backdrops nobody
 * asked for (large, flat, named like a floor, with nothing attached), drops an unrequested sky / environment, and lays a requested ground
 * plane flat when it was left standing on edge (a plane faces +z, so an unrotated "floor" plane is a wall). Returns what changed.
 */
export function cleanStage(spec: Scene3DSpec, request: string | undefined): { spec: Scene3DSpec; notes: string[] } | null {
  if (!spec.parts?.length) return null;
  const req = String(request ?? "");
  const setting = /\b(floor|ground|road|street|track|rail|runway|terrain|landscape|field|room|table|desk|garden|lawn|park|farm|city|town|village|scene|environment|world|sky|space|night|sunset|sunrise|ocean|sea|river|lake|beach|mountain|forest|launch|launchpad|pad|flight|fly|flying|drive|driving|journey|orbit|race|stadium|stage|house|building)\b/i.test(req);
  const notes: string[] = [];
  const FLOORY = /\b(floor|ground|terrain|lawn|grass|backdrop|plinth|ground-plane|base-plane|floorplane|groundplane|platform-floor)\b/i;
  const wordsOf = (p: Scene3DPart) => `${p.id} ${p.group ?? ""} ${p.label ?? ""}`.replace(/[-_]/g, " ");
  const boxes = new Map(spec.parts.map((p) => [p.id, worldBox(p)]));
  const hasKids = new Set(spec.parts.map((p) => p.parent).filter(Boolean) as string[]);
  const others = spec.parts.filter((p) => !FLOORY.test(wordsOf(p)) && boxes.get(p.id));
  const span = (k: number) => { const bs = others.map((p) => boxes.get(p.id)!); return bs.length ? Math.max(...bs.map((b) => b.hi[k]!)) - Math.min(...bs.map((b) => b.lo[k]!)) : 0; };
  const footX = span(0), footZ = span(2);
  let parts = spec.parts.slice();
  const upright: string[] = [];
  parts = parts.filter((p) => {
    if (!FLOORY.test(wordsOf(p)) || hasKids.has(p.id)) return true;
    const b = boxes.get(p.id);
    const flat = p.type === "plane" || (b && Math.min(b.hi[1]! - b.lo[1]!, 1e9) < 0.15 * Math.max(b.hi[0]! - b.lo[0]!, b.hi[2]! - b.lo[2]!));
    const big = b ? (b.hi[0]! - b.lo[0]!) >= 1.1 * footX || (b.hi[2]! - b.lo[2]!) >= 1.1 * footZ : p.type === "plane";
    if (!setting && flat && big) { notes.push(`removed "${p.id}": a floor nobody asked for (the stage stays transparent)`); return false; }
    if (p.type === "plane") {
      const q = (p.quat && p.quat.length === 4 ? p.quat : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number])) as [number, number, number, number];
      const n = rotateVec(q, [0, 0, 1]);
      if (Math.abs(n[1]) < 0.5) upright.push(p.id);
    }
    return true;
  });
  if (upright.length) {
    // lay it flat: its normal (+z) turned to +y, keeping its position
    const flatQ = eulerToQuat([-90, 0, 0]);
    parts = parts.map((p) => (upright.includes(p.id) ? { ...p, quat: [flatQ[0], flatQ[1], flatQ[2], flatQ[3]].map((v) => Math.round(v * 1e5) / 1e5) as [number, number, number, number], rot: undefined } : p));
    notes.push(`laid ${upright.map((u) => `"${u}"`).join(", ")} flat (a ground plane was standing on edge)`);
  }
  const out: Scene3DSpec = { ...spec, parts };
  if (!setting && spec.environment) { delete (out as { environment?: unknown }).environment; notes.push("dropped the sky and ground nobody asked for (transparent background)"); }
  if (!setting && out.floor === true) { out.floor = false; }
  return notes.length ? { spec: out, notes } : null;
}

/**
 * Exact fixes for the review loop: real coordinates, not advice. Every group of parts that touches nothing in the main model (an
 * "island") gets the minimal translation that makes its box touch what it belongs to (its parent, else the nearest part of the main
 * model), written as ready-to-apply patches that place each of its roots by an anchor on that part plus an exact world offset (so the
 * fix is right in any frame, however the parent is rotated). Moving parts, arrows, flames and planes are left to the model.
 */
export function exactFixes(spec: Scene3DSpec): Array<{ ids: string[]; to: string; move: number[]; patches: Array<Record<string, unknown>> }> {
  const parts = spec.parts ?? [];
  if (parts.length < 2 || parts.length > MAX_PARTS) return [];
  return [...orientationFixes(parts), ...islandFixes(spec, parts)];
}

/**
 * Orientation, exactly: a vehicle's wheel lying flat (its axle pointing up, among several wheels near the ground) is stood on edge with
 * its axle across the vehicle: the horizontal axis perpendicular to the vehicle's length.
 */
function orientationFixes(parts: Scene3DPart[]): Array<{ ids: string[]; to: string; move: number[]; patches: Array<Record<string, unknown>> }> {
  const WHEEL = /\b(wheel|wheels|tyre|tire|tyres|tires|rim|rims)\b/i, NOT = /\b(steering|gear|fly|turntable|ferris|potter|spinning|water|mill|roulette|helm)\b/i;
  const words = (p: Scene3DPart) => `${p.id} ${p.group ?? ""} ${p.label ?? ""}`.replace(/[-_]/g, " ");
  const wheels = parts.filter((p) => /^(cylinder|torus|lathe|ring)$/.test(p.type) && WHEEL.test(words(p)) && !NOT.test(words(p)) && Array.isArray(p.pos));
  if (wheels.length < 2) return [];
  const pos = (p: Scene3DPart) => p.pos as number[];
  const minY = Math.min(...parts.map((p) => (Array.isArray(p.pos) ? (p.pos as number[])[1]! : 0)));
  const ext = (k: number) => { const v = parts.filter((p) => Array.isArray(p.pos)).map((p) => pos(p)[k]!); return Math.max(...v) - Math.min(...v); };
  const lateral = ext(0) >= ext(2) ? "z" : "x";
  const flat = wheels.filter((p) => {
    if (pos(p)[1]! - minY > 1.5 * Math.max(0.2, Number(p.size?.[0] ?? 0.4))) return false;
    const q = (p.quat && p.quat.length === 4 ? p.quat : eulerToQuat((p.rot ?? [0, 0, 0]) as [number, number, number])) as [number, number, number, number];
    return Math.abs(rotateVec(q, p.type === "torus" || p.type === "ring" ? [0, 0, 1] : [0, 1, 0])[1]) > 0.8;
  });
  return flat.length ? [{ ids: flat.map((p) => p.id), to: `axis ${lateral}`, move: [0, 0, 0], patches: flat.map((p) => ({ op: "update", id: p.id, set: { axis: lateral }, unset: ["rot", "quat"] })) }] : [];
}

function islandFixes(spec: Scene3DSpec, parts: Scene3DPart[]): Array<{ ids: string[]; to: string; move: number[]; patches: Array<Record<string, unknown>> }> {
  const moving = new Set<string>((spec.timeline?.tracks ?? []).map((t) => t.target));
  const boxes = parts.map((p) => worldBox(p));
  const idx = parts.map((_, i) => i).filter((i) => boxes[i]);
  if (idx.length < 2) return [];
  const size = Math.max(...[0, 1, 2].map((k) => Math.max(...idx.map((i) => boxes[i]!.hi[k]!)) - Math.min(...idx.map((i) => boxes[i]!.lo[k]!))), 0.1);
  const eps = Math.max(0.01, size * 0.005);
  const root = parts.map((_, i) => i), find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)));
  const touch = (a: { lo: number[]; hi: number[] }, b: { lo: number[]; hi: number[] }) => [0, 1, 2].every((k) => a.lo[k]! <= b.hi[k]! + eps && b.lo[k]! <= a.hi[k]! + eps);
  for (const a of idx) for (const b of idx) if (a < b && touch(boxes[a]!, boxes[b]!)) root[find(a)] = find(b);
  const vol = (b: { lo: number[]; hi: number[] }) => [0, 1, 2].reduce((v, k) => v * Math.max(1e-6, b.hi[k]! - b.lo[k]!), 1);
  const comps = new Map<number, number[]>();
  for (const i of idx) comps.set(find(i), [...(comps.get(find(i)) ?? []), i]);
  if (comps.size < 2) return [];
  const mainRoot = [...comps.entries()].sort((x, y) => y[1].reduce((n, i) => n + vol(boxes[i]!), 0) - x[1].reduce((n, i) => n + vol(boxes[i]!), 0))[0]![0];
  const byId = new Map(parts.map((p, i) => [p.id, i]));
  const centreOf = (b: { lo: number[]; hi: number[] }) => [0, 1, 2].map((k) => (b.lo[k]! + b.hi[k]!) / 2);
  const gapBetween = (a: { lo: number[]; hi: number[] }, b: { lo: number[]; hi: number[] }) => Math.hypot(...[0, 1, 2].map((k) => Math.max(0, b.lo[k]! - a.hi[k]!, a.lo[k]! - b.hi[k]!)));
  const out: Array<{ ids: string[]; to: string; move: number[]; patches: Array<Record<string, unknown>> }> = [];
  for (const [r, members] of comps) {
    if (r === mainRoot) continue;
    const ms = members.map((i) => parts[i]!);
    if (ms.some((m) => m.anim || moving.has(m.id) || moving.has(m.group ?? "") || m.type === "arrow" || m.shader || m.type === "plane")) continue;
    const rootsOf = ms.filter((m) => !m.parent || !members.includes(byId.get(m.parent) ?? -1));
    // what it belongs to: a root's parent outside the island, else the nearest part of the main model
    let anchor = rootsOf.map((m) => m.parent).find((pid) => pid && byId.has(pid) && !members.includes(byId.get(pid)!) && boxes[byId.get(pid)!]);
    const ib = { lo: [0, 1, 2].map((k) => Math.min(...members.map((i) => boxes[i]!.lo[k]!))), hi: [0, 1, 2].map((k) => Math.max(...members.map((i) => boxes[i]!.hi[k]!))) };
    if (!anchor) { const main = comps.get(mainRoot)!; const near = main.slice().sort((a, b) => gapBetween(ib, boxes[a]!) - gapBetween(ib, boxes[b]!))[0]; if (near === undefined) continue; anchor = parts[near]!.id; }
    const tb = boxes[byId.get(anchor)!]!;
    const isz = Math.max(...[0, 1, 2].map((k) => ib.hi[k]! - ib.lo[k]!));
    const sep = [0, 1, 2].map((k) => (tb.lo[k]! > ib.hi[k]! ? tb.lo[k]! - ib.hi[k]! : ib.lo[k]! > tb.hi[k]! ? -(ib.lo[k]! - tb.hi[k]!) : 0));
    if (Math.hypot(sep[0]!, sep[1]!, sep[2]!) < 1e-4) continue;
    const d = sep.map((v) => (v === 0 ? 0 : v + Math.sign(v) * Math.min(0.01, isz * 0.05)));
    const tc = centreOf(tb), r5 = (v: number) => Math.round(v * 1e4) / 1e4;
    const patches = rootsOf.map((m) => { const c = (Array.isArray(m.pos) ? (m.pos as number[]) : [0, 0, 0]).map((v, k) => v + d[k]!); return { op: "update", id: m.id, set: { pos: { at: `${anchor}.center`, offset: [0, 1, 2].map((k) => r5(c[k]! - tc[k]!)) } } }; });
    out.push({ ids: ms.map((m) => m.id), to: anchor, move: d.map(r5), patches });
    if (out.length >= 8) break;
  }
  return out;
}
