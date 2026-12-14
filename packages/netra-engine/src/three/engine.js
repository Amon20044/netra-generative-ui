// Netra 3D engine: runs INSIDE the sandboxed artifact iframe and renders a NORMALIZED JSON scene spec.
// The model never writes Three.js: it writes a tiny spec (an asset id + params, or a list of primitive parts),
// and this engine builds the geometry, materials, lights, camera, gestures and narration deterministically.
//
//  - Renderer: WebGPU when available, automatic WebGL2 fallback (three/webgpu WebGPURenderer). Transparent background.
//  - Shaders: pre-made TSL node materials (fresnel-glow, atmosphere, hologram, heat, flame, toon), same code on both backends.
//  - Gestures: rotate (drag), zoom (Ctrl/Cmd+wheel, pinch), pan (Shift+drag, right-drag, two fingers), double-click reset.
//    Plain scrolling is never hijacked; touch keeps native vertical scroll until "Interact" is switched on.
//  - Performance: DPR cap 2, render only while something changes or is being watched, paused in hidden tabs, disposed on unload.
// Extension: window.NX3D.registerAsset(id, fn) / registerShader(id, fn) (see docs/three.md).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
// TSL (the shader node library) is ~1MB: only scenes that use a pre-made shader pay for it. Everything else renders without it.
let float, vec3, tslColor, mix, pow, oneMinus, dot, normalize, max, smoothstep, sin, positionWorld, normalWorld, cameraPosition, positionLocal, normalLocal, time, mx_noise_float;
let tslPromise = null;
function ensureTSL() {
  if (float) return Promise.resolve();
  return (tslPromise ||= import("three/tsl").then((m) => {
    ({ float, vec3, color: tslColor, mix, pow, oneMinus, dot, normalize, max, smoothstep, sin, positionWorld, normalWorld, cameraPosition, positionLocal, normalLocal, time, mx_noise_float } = m);
  }));
}

/*@inline limits.ts*/
/*@inline math.js*/
/*@inline sdf.js*/

const NX3D = (window.NX3D = window.NX3D || {});
NX3D.revision = THREE.REVISION;
NX3D.scenes = NX3D.scenes || [];
NX3D.assets = NX3D.assets || {};
NX3D.shaders = NX3D.shaders || {};
NX3D.registerAsset = (id, fn) => { NX3D.assets[id] = fn; };
NX3D.registerShader = (id, fn) => { NX3D.shaders[id] = fn; };

const clamp = (v, a, b) => Math.min(b, Math.max(a, Number.isFinite(+v) ? +v : a));
const reduced = (() => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } })();
const vec = (a, d) => (Array.isArray(a) && a.length >= 3 ? [clamp(a[0], -200, 200), clamp(a[1], -200, 200), clamp(a[2], -200, 200)] : d || [0, 0, 0]);

// ------------------------------------------------------------------ materials
// Physically based presets. c colour, m metalness, r roughness, o opacity, e emissive intensity, cc clearcoat (+ccr roughness), ior, sh sheen.
// Anything here (or a spec-level `materials` entry) is plain data, so a model can describe a new material in JSON and the engine builds it.
const PRESETS = {
  white: { c: 0xf2f4f8, m: 0, r: 0.4, cc: 0.4, ccr: 0.2 }, dark: { c: 0x3a4152, m: 0.2, r: 0.5, cc: 0.3, ccr: 0.3 },
  red: { c: 0xe5484d, m: 0, r: 0.38, cc: 0.6, ccr: 0.15 }, orange: { c: 0xff8a3d, m: 0, r: 0.4, cc: 0.6, ccr: 0.15 }, yellow: { c: 0xffd23f, m: 0, r: 0.4, cc: 0.6, ccr: 0.15 },
  green: { c: 0x30c48d, m: 0, r: 0.42, cc: 0.5, ccr: 0.2 }, teal: { c: 0x22b8cf, m: 0, r: 0.4, cc: 0.5, ccr: 0.2 }, blue: { c: 0x4c8dff, m: 0, r: 0.36, cc: 0.6, ccr: 0.15 },
  purple: { c: 0x8b5cf6, m: 0, r: 0.38, cc: 0.6, ccr: 0.15 }, pink: { c: 0xec4899, m: 0, r: 0.4, cc: 0.6, ccr: 0.15 },
  metal: { c: 0xd5dcea, m: 1, r: 0.3 }, chrome: { c: 0xf4f6fb, m: 1, r: 0.06 }, steel: { c: 0xaeb6c4, m: 1, r: 0.28 }, gold: { c: 0xffc857, m: 1, r: 0.2 }, copper: { c: 0xd98a5a, m: 1, r: 0.24 }, aluminium: { c: 0xd9dde5, m: 1, r: 0.38 },
  plastic: { c: 0xdfe6f5, m: 0, r: 0.28, cc: 1, ccr: 0.06 }, "plastic-matte": { c: 0xdfe6f5, m: 0, r: 0.62 }, rubber: { c: 0x1d2027, m: 0, r: 0.95, sh: 0.4 }, ceramic: { c: 0xf4f1ea, m: 0, r: 0.16, cc: 0.9, ccr: 0.04 }, wood: { c: 0x9a6a3b, m: 0, r: 0.72 },
  water: { c: 0x5aa9ff, m: 0, r: 0.02, o: 0.55, ior: 1.33, cc: 1, ccr: 0 }, glass: { c: 0x9ad7ff, m: 0, r: 0.04, o: 0.32, ior: 1.5, cc: 1, ccr: 0 }, ice: { c: 0xcfeaff, m: 0, r: 0.12, o: 0.7, ior: 1.31, cc: 0.6, ccr: 0.1 },
  rubber2: { c: 0x2a2d35, m: 0, r: 0.9 }, emissive: { c: 0xffffff, m: 0, r: 0.6, e: 1.4 },
};
NX3D.presets = PRESETS;

// Theme tokens: the 3D scene follows the host's --primary / --accent so it matches the product's look.
const THEME = (() => {
  const cs = getComputedStyle(document.documentElement);
  const get = (name, d) => { const v = cs.getPropertyValue(name).trim(); try { return new THREE.Color(v || d); } catch (e) { return new THREE.Color(d); } };
  // Is the page behind the transparent stage light or dark? Read from the page's own background, else the colour-scheme preference.
  const lum = (node) => {
    if (!node) return null;
    const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(node).backgroundColor || "");
    if (!m) return null;
    const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    return a > 0.05 ? (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 : null;
  };
  const l = lum(document.body) ?? lum(document.documentElement);
  const light = l !== null ? l > 0.5 : !(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  return { primary: get("--primary", "#d97757"), accent: get("--accent", "#6a9bcc"), light };
})();
NX3D.theme = THEME;
// Playback speed is the frame's virtual clock (see controlRuntime): performance.now() and rAF timestamps are already scaled by the host's speed slider.

// ------------------------------------------------------------------ toon look: banded light, a dark outline, a coloured outline on highlight
const TOON_BANDS = [0.3, 0.56, 0.8, 1];
const toonRamp = (() => {
  const data = new Uint8Array(TOON_BANDS.map((v) => Math.round(v * 255)));
  const t = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
})();
const TOON_CACHE = new WeakMap();
/** Toon twin of a lit material. Unlit and additive effect materials (glows, trails, labels) are left alone: they are light, not surfaces. */
function toonOf(m) {
  if (!m || m.userData.toon) return m;
  if (TOON_CACHE.has(m)) return TOON_CACHE.get(m);
  let out = m;
  const lit = m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshToonMaterial;
  if (lit && !(m.transparent && m.blending === THREE.AdditiveBlending)) {
    const metal = m.metalness || 0;
    const t = new THREE.MeshToonNodeMaterial({
      color: m.color ? m.color.clone().lerp(new THREE.Color(0xffffff), metal * 0.2) : new THREE.Color(0xcfd6e4),
      map: m.map || null, vertexColors: !!m.vertexColors, gradientMap: toonRamp,
      transparent: !!m.transparent, opacity: m.opacity === undefined ? 1 : m.opacity, side: m.side, depthWrite: m.depthWrite,
    });
    if (m.emissive && (m.emissiveIntensity || 0) > 0) { t.emissive = m.emissive.clone(); t.emissiveIntensity = m.emissiveIntensity; }
    if (m.colorNode) t.colorNode = m.colorNode;
    if (m.emissiveNode) t.emissiveNode = m.emissiveNode;
    if (m.opacityNode) t.opacityNode = m.opacityNode;
    if (m.positionNode) t.positionNode = m.positionNode;
    t.userData = { ...m.userData, toon: true };
    out = t;
  }
  TOON_CACHE.set(m, out);
  return out;
}
const INK = new THREE.MeshBasicNodeMaterial({ color: 0x0b0b0d, side: THREE.BackSide });
const INK_HI = new THREE.MeshBasicNodeMaterial({ color: THEME.primary.clone(), side: THREE.BackSide });
const INK_DIM = new THREE.MeshBasicNodeMaterial({ color: 0x0b0b0d, side: THREE.BackSide, transparent: true, opacity: 0.12, depthWrite: false });
const OUTLINES = new Map();
/** Offset every vertex along the area-averaged normal of its position (so hard edges do not split) to make the inverted-hull outline. */
function outlineGeometry(geo, t) {
  const key = geo.uuid + ":" + t.toPrecision(6);
  if (OUTLINES.has(key)) return OUTLINES.get(key);
  const g = geo.clone();
  const pos = g.attributes.position, nor = g.attributes.normal;
  if (!nor) { OUTLINES.set(key, g); return g; }
  const sum = new Map();
  const k = (i) => Math.round(pos.getX(i) * 1e3) + "," + Math.round(pos.getY(i) * 1e3) + "," + Math.round(pos.getZ(i) * 1e3);
  for (let i = 0; i < pos.count; i++) { const kk = k(i); const s = sum.get(kk) || [0, 0, 0]; s[0] += nor.getX(i); s[1] += nor.getY(i); s[2] += nor.getZ(i); sum.set(kk, s); }
  for (let i = 0; i < pos.count; i++) {
    const s = sum.get(k(i)); const l = Math.hypot(s[0], s[1], s[2]) || 1;
    pos.setXYZ(i, pos.getX(i) + (s[0] / l) * t, pos.getY(i) + (s[1] / l) * t, pos.getZ(i) + (s[2] / l) * t);
  }
  pos.needsUpdate = true;
  OUTLINES.set(key, g);
  return g;
}
function finishSurfaces(root, modelRadius, toon) {
  const world = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.userData.isOutline) return;
    if (toon) o.material = toonOf(o.material);
    const m = o.material;
    const opaque = !m.transparent || m.opacity >= 0.9;
    if ((!toon && !m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial) || !opaque || m.wireframe || !o.geometry.attributes.normal || o.geometry.attributes.position.count > 40000) return;
    o.getWorldScale(world);
    const s = Math.max(Math.abs(world.x), Math.abs(world.y), Math.abs(world.z), 1e-4);
    o.geometry.computeBoundingBox();
    const dims = o.geometry.boundingBox.getSize(new THREE.Vector3());
    const t = Math.min(modelRadius * (toon ? 0.017 : 0.0022) / s, dims.length() * 0.004);
    const material = toon ? INK : new THREE.MeshBasicNodeMaterial({
      color: m.color.clone().multiplyScalar(0.42), side: THREE.BackSide, transparent: true, opacity: 0.46, depthWrite: false,
    });
    const ol = new THREE.Mesh(outlineGeometry(o.geometry, t), material);
    ol.userData.restMaterial = material;
    ol.userData.focusMaterial = toon ? INK_HI : material;
    ol.userData.isOutline = true; ol.raycast = () => {}; ol.renderOrder = -1;
    o.add(ol); o.userData.outline = ol;
  });
}

function colorOf(c, fallback) {
  if (c === "primary") return THEME.primary.clone();
  if (c === "accent") return THEME.accent.clone();
  if (typeof c === "string") {
    if (/^#[0-9a-f]{3,8}$/i.test(c)) return new THREE.Color(c);
    if (PRESETS[c]) return new THREE.Color(PRESETS[c].c);
  }
  return new THREE.Color(fallback === undefined ? 0xcfd6e4 : fallback);
}

const fresnel = (power) => {
  const view = normalize(cameraPosition.sub(positionWorld));
  return pow(oneMinus(max(dot(normalWorld, view), 0)), float(power));
};

NX3D.registerShader("fresnel-glow", (p) => {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const f = fresnel(2.4);
  m.colorNode = tslColor(colorOf(p.color, 0x6aa7ff)).mul(f.mul(1.8));
  m.opacityNode = f;
  return m;
});
NX3D.registerShader("atmosphere", (p) => {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const f = fresnel(3.2);
  m.colorNode = tslColor(colorOf(p.color, 0x5aa9ff)).mul(f.mul(2.2));
  m.opacityNode = f.mul(0.9);
  return m;
});
NX3D.registerShader("hologram", (p) => {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const scan = sin(positionWorld.y.mul(46).add(time.mul(2.4))).mul(0.5).add(0.5);
  const flick = sin(time.mul(23)).mul(0.04).add(0.96);
  const f = fresnel(1.5);
  m.colorNode = tslColor(colorOf(p.color, 0x4cd9ff)).mul(f.mul(1.3).add(0.3)).mul(scan.mul(0.45).add(0.65)).mul(flick);
  m.opacityNode = f.mul(0.85).add(0.14).mul(scan.mul(0.4).add(0.6));
  return m;
});
NX3D.registerShader("heat", (p) => {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0.1 });
  const lo = clamp(p.from, -50, 50), hi = clamp(p.to === undefined ? 4 : p.to, -50, 50);
  const t = smoothstep(float(lo), float(hi === lo ? lo + 1 : hi), positionLocal.y);
  const cold = tslColor(colorOf(p.color, 0x3b82f6)), mid = tslColor(new THREE.Color(0xfacc15)), hot = tslColor(new THREE.Color(0xef4444));
  m.colorNode = mix(mix(cold, mid, smoothstep(0, 0.55, t)), hot, smoothstep(0.5, 1, t));
  return m;
});
NX3D.registerShader("flame", (p) => {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const lo = clamp(p.from, -50, 50), hi = clamp(p.to === undefined ? 1 : p.to, -50, 50);
  const t = smoothstep(float(lo), float(hi === lo ? lo + 1 : hi), positionLocal.y);
  const flick = sin(time.mul(19).add(positionLocal.y.mul(7))).mul(0.14).add(0.86);
  m.colorNode = mix(tslColor(new THREE.Color(0xfff3c4)), tslColor(colorOf(p.color, 0xff6a1a)), t).mul(1.6).mul(flick);
  m.opacityNode = oneMinus(t).pow(1.1).mul(flick);
  return m;
});
// Living membrane: noise-displaced vertices (GPU) + fresnel rim + slow pulse. Cells, organelles, bubbles.
NX3D.registerShader("membrane", (p) => {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const c = tslColor(colorOf(p.color, THEME.accent));
  const drift = vec3(time.mul(0.35), time.mul(0.22), time.mul(0.15));
  const disp = mx_noise_float(positionLocal.mul(float(p.freq || 1.5)).add(drift)).mul(float(p.amp === undefined ? 0.07 : p.amp));
  m.positionNode = positionLocal.add(normalLocal.mul(disp));
  const f = fresnel(2);
  const pulse = sin(time.mul(1.6)).mul(0.15).add(0.85);
  m.colorNode = c.mul(f.mul(1.6).add(0.2)).mul(pulse);
  m.opacityNode = f.mul(0.75).add(0.14);
  return m;
});
// Flow: a glowing particle seen THROUGH the surfaces it travels inside (blood in a heart, fuel in an engine, current in a wire). Additive, no depth test.
NX3D.registerShader("flow", (p) => {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  // a soft orb of light: bright where the sphere faces the eye, fading to nothing at its rim (no hard disc edge)
  const facing = max(dot(normalWorld, normalize(cameraPosition.sub(positionWorld))), 0);
  m.colorNode = tslColor(colorOf(p.color, THEME.primary)).mul(facing.mul(1.3).add(0.35)).mul(sin(time.mul(p.speed || 3).add(p.phase || 0)).mul(0.15).add(1.1));
  m.opacityNode = pow(facing, float(1.4));
  return m;
});
// Pulsing emissive: ATP, signals, highlighted DNA. Opaque, so bloom-like without post-processing.
NX3D.registerShader("glow", (p) => {
  const m = new THREE.MeshBasicNodeMaterial();
  m.colorNode = tslColor(colorOf(p.color, THEME.primary)).mul(sin(time.mul(p.speed || 2.4).add(p.phase || 0)).mul(0.28).add(1.05));
  return m;
});
// A procedural world: seeded noise decides ocean, shallows, land, rock and ice caps; oceans are glossy, land is rough. One shader, every planet.
NX3D.registerShader("planet", (p) => {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  const R = float(clamp(p.radius || 2, 0.1, 20));
  const seed = vec3(float((p.seed | 0) * 1.7), float((p.seed | 0) * 0.9), float(0));
  const n = mx_noise_float(positionLocal.mul(float(p.freq || 1.5)).add(seed)).add(mx_noise_float(positionLocal.mul(float((p.freq || 1.5) * 2.3)).add(seed)).mul(0.35));
  const deep = tslColor(colorOf(p.ocean, 0x15479e)), shallow = tslColor(0x3aa6e6), grass = tslColor(colorOf(p.land, 0x3f9b4a)), rock = tslColor(0x8d7b5a), snow = tslColor(0xf4f8ff);
  const land = smoothstep(float(0.02), float(0.1), n);
  const sea = mix(deep, shallow, smoothstep(float(-0.25), float(0.02), n));
  const ground = mix(grass, rock, smoothstep(float(0.2), float(0.5), n));
  const polar = smoothstep(float(0.8), float(0.95), positionLocal.y.div(R).abs().add(n.mul(0.08)));
  m.colorNode = mix(mix(sea, ground, land), snow, polar);
  m.roughnessNode = mix(float(0.22), float(0.85), land.max(polar));
  return m;
});
NX3D.registerShader("clouds", (p) => {
  const m = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 1, metalness: 0 });
  const drift = vec3(time.mul(0.02), float(0), time.mul(0.012));
  const n = mx_noise_float(positionLocal.mul(float(p.freq || 2.4)).add(drift).add(vec3(7, 3, 1)));
  m.colorNode = tslColor(0xffffff);
  m.opacityNode = smoothstep(float(0.18), float(0.6), n).mul(0.62);
  return m;
});
NX3D.registerShader("toon", (p) => {
  const m = new THREE.MeshToonNodeMaterial({ color: colorOf(p.color, THEME.primary.getHex()) });
  return m;
});

const MATERIALS = new Map();
const matKey = (p) => [p.material || "", p.color || "", p.shader || "", p.from, p.to, p.speed, p.phase, p.freq, p.amp, p.group || ""].join("|");

function physical(pre, color) {
  const needsPhysical = pre.cc !== undefined || pre.ior !== undefined || pre.sh !== undefined;
  const params = { color, metalness: pre.m === undefined ? 0 : pre.m, roughness: pre.r === undefined ? 0.5 : pre.r };
  let m;
  if (needsPhysical) {
    m = new THREE.MeshPhysicalNodeMaterial(params);
    if (pre.cc !== undefined) { m.clearcoat = pre.cc; m.clearcoatRoughness = pre.ccr === undefined ? 0.1 : pre.ccr; }
    if (pre.ior !== undefined) m.ior = clamp(pre.ior, 1, 2.4);
    if (pre.sh !== undefined) { m.sheen = pre.sh; m.sheenRoughness = 0.6; }
  } else m = new THREE.MeshStandardNodeMaterial(params);
  if (pre.o !== undefined && pre.o < 1) { m.transparent = true; m.opacity = pre.o; m.depthWrite = false; m.side = THREE.DoubleSide; }
  if (pre.e) { m.emissive = new THREE.Color(color); m.emissiveIntensity = pre.e; }
  return m;
}

// Spec-level material definitions: { materials: { "brass": { color, metalness, roughness, clearcoat, opacity, ior, emissive } } }.
function materialPreset(d) {
  return { c: colorOf(d.color, 0xcccccc).getHex(), m: clamp(d.metalness, 0, 1), r: d.roughness === undefined ? 0.5 : clamp(d.roughness, 0.02, 1), ...(d.clearcoat !== undefined ? { cc: clamp(d.clearcoat, 0, 1), ccr: clamp(d.clearcoatRoughness === undefined ? 0.1 : d.clearcoatRoughness, 0, 1) } : {}), ...(d.opacity !== undefined && d.opacity < 1 ? { o: clamp(d.opacity, 0.05, 1) } : {}), ...(d.ior !== undefined ? { ior: d.ior } : {}), ...(d.emissive ? { e: clamp(d.emissive, 0, 4) } : {}), ...(d.sheen ? { sh: clamp(d.sheen, 0, 1) } : {}) };
}
function defineMaterials(defs) {
  Object.keys(defs || {}).slice(0, 12).forEach((name) => { PRESETS[name] = materialPreset(defs[name] || {}); });
}
NX3D.defineMaterials = defineMaterials;

function makeMaterial(p, materials) {
  const customPreset = materials && Object.hasOwn(materials, p.material) ? materials[p.material] : null;
  const preset = customPreset ? materialPreset(customPreset) : PRESETS[p.material] || PRESETS.white;
  const key = matKey(p) + JSON.stringify(preset);
  const hit = MATERIALS.get(key);
  if (hit) return hit;
  const custom = p.shader && NX3D.shaders[p.shader];
  let m;
  if (custom) m = custom(p);
  else m = physical(preset, p.color ? colorOf(p.color) : new THREE.Color(preset.c));
  m.userData.baseOpacity = m.opacity === undefined ? 1 : m.opacity;
  m.userData.baseTransparent = !!m.transparent;
  m.userData.baseDepthWrite = m.depthWrite;
  MATERIALS.set(key, m);
  return m;
}

// ------------------------------------------------------------------ geometry
function displace(geo, noise) {
  const amp = clamp(noise.amp === undefined ? 0.1 : noise.amp, 0, 3), freq = clamp(noise.freq === undefined ? 1.5 : noise.freq, 0.05, 12), seed = noise.seed | 0;
  const pos = geo.attributes.position;
  const tmpDir = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let d = fbm(x * freq, y * freq, z * freq, seed, 3);
    if (noise.ridge) d = (1 - Math.abs(d)) * 2 - 1; // ridged noise: folds and gyri
    d *= amp;
    // Push along the radial direction from the centre, which depends only on the position: vertices that share a place (cone seams, poles)
    // move identically, so the surface never cracks (pushing along per-vertex normals tore seams and speckled the shading).
    tmpDir.set(x, y, z);
    if (tmpDir.lengthSq() < 1e-8) tmpDir.set(0, 1, 0); else tmpDir.normalize();
    pos.setXYZ(i, x + tmpDir.x * d, y + tmpDir.y * d, z + tmpDir.z * d);
  }
  geo.computeVertexNormals();
  return geo;
}

function arrowGeometry(len, r) {
  // A finished arrow: a rounded tail cap, a shaft, a collar and a head in proportion to the shaft (not to the length, so long arrows
  // do not grow giant heads). The tail starts at the origin and the tip ends at `len` along +y.
  const headLen = Math.min(len * 0.32, Math.max(r * 7, len * 0.18)), shaftLen = Math.max(0.001, len - headLen);
  const tail = new THREE.SphereGeometry(r * 1.15, 14, 10); tail.translate(0, r * 0.6, 0);
  const shaft = new THREE.CylinderGeometry(r, r, shaftLen, 16); shaft.translate(0, shaftLen / 2, 0);
  const collar = new THREE.CylinderGeometry(r * 2.7, r * 2.7, r * 0.6, 20); collar.translate(0, shaftLen + r * 0.3, 0);
  const head = new THREE.ConeGeometry(r * 2.7, headLen, 22); head.translate(0, shaftLen + headLen / 2, 0);
  return mergeGeometries([tail.toNonIndexed(), shaft.toNonIndexed(), collar.toNonIndexed(), head.toNonIndexed()]);
}

// Level of detail: small parts get fewer segments, and `quality` scales everything. Identical parts share one geometry (cache below).
const QUALITY = { low: 0.6, medium: 1, high: 1.5 };
let quality = 1;
const seg = (base, r) => Math.max(8, Math.round(base * quality * (r < 0.15 ? 0.45 : r < 0.5 ? 0.7 : 1)));
const GEOS = new Map();
// ------------------------------------------------------------------ procedural geometry kit (the "write the generator" way)
// A mesh is { p: [x,y,z,...], i: [a,b,c,...] }. Everything composes: loft a body, lathe a wheel, sweep a pipe, mirror a wing, merge.
// Model-written generator code ("type":"proc") gets this kit as K and returns a mesh, a list of meshes, or OBJ text.
const KIT = (() => {
  const M = (p, i) => ({ p: p || [], i: i || [] });
  const CAP = 400000; // floats: about 133k vertices per part
  function merge() {
    const out = M(), list = [].concat.apply([], Array.prototype.slice.call(arguments));
    for (const m of list) {
      if (!m || !m.p) continue;
      const o = out.p.length / 3;
      for (let k = 0; k < m.p.length; k++) out.p.push(m.p[k]);
      for (let k = 0; k < m.i.length; k++) out.i.push(m.i[k] + o);
      if (out.p.length > CAP) throw new Error("mesh too large");
    }
    return out;
  }
  const xf = (m, fn) => { const p = m.p.slice(); for (let k = 0; k < p.length; k += 3) { const v = fn(p[k], p[k + 1], p[k + 2]); p[k] = v[0]; p[k + 1] = v[1]; p[k + 2] = v[2]; } return M(p, m.i.slice()); };
  const move = (m, x, y, z) => xf(m, (a, b, c) => [a + (x || 0), b + (y || 0), c + (z || 0)]);
  const scale = (m, sx, sy, sz) => { sx = sx === undefined ? 1 : sx; sy = sy === undefined ? sx : sy; sz = sz === undefined ? sx : sz; return xf(m, (a, b, c) => [a * sx, b * sy, c * sz]); };
  const rotate = (m, axis, deg) => { const r = (deg || 0) * DEG, c = Math.cos(r), s = Math.sin(r); return xf(m, (x, y, z) => (axis === "x" ? [x, y * c - z * s, y * s + z * c] : axis === "y" ? [x * c + z * s, y, -x * s + z * c] : [x * c - y * s, x * s + y * c, z])); };
  const mirror = (m, axis) => { const k = { x: 0, y: 1, z: 2 }[axis || "z"]; const p = m.p.slice(); for (let j = k; j < p.length; j += 3) p[j] = -p[j]; const i = []; for (let j = 0; j < m.i.length; j += 3) i.push(m.i[j], m.i[j + 2], m.i[j + 1]); return M(p, i); };
  const array = (m, n, dx, dy, dz, axis, deg) => { const out = []; for (let k = 0; k < Math.min(200, n || 1); k++) out.push(move(deg ? rotate(m, axis || "y", deg * k) : m, (dx || 0) * k, (dy || 0) * k, (dz || 0) * k)); return merge(out); };
  const fromGeometry = (g) => { const pos = g.attributes.position.array, p = Array.from(pos), i = g.index ? Array.from(g.index.array) : Array.from({ length: pos.length / 3 }, (_, k) => k); g.dispose(); return M(p, i); };
  // Catmull-Rom through a list of numbers, `sub` samples per span
  const spline = (vals, sub) => { const out = []; const n = vals.length; for (let s = 0; s < n - 1; s++) { const p0 = vals[Math.max(0, s - 1)], p1 = vals[s], p2 = vals[s + 1], p3 = vals[Math.min(n - 1, s + 2)]; for (let t = 0; t < sub; t++) { const u = t / sub, u2 = u * u, u3 = u2 * u; out.push(0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3)); } } out.push(vals[n - 1]); return out; };
  /** A hull through cross-sections along +x: stations [[x, width, height, centreY = 0, square = 0.5]], square 0 = round, 1 = boxy. */
  function loft(stations, o) {
    o = o || {};
    const st = (stations || []).filter((q) => Array.isArray(q) && q.length >= 3).slice(0, 64).map((q) => [+q[0] || 0, Math.max(0, +q[1] || 0), Math.max(0, +q[2] || 0), +q[3] || 0, q[4] === undefined ? 0.5 : Math.min(1, Math.max(0, +q[4]))]);
    if (st.length < 2) return M();
    const sub = Math.max(1, Math.min(16, o.smooth === undefined ? 6 : o.smooth)), seg = Math.max(8, Math.min(96, o.seg || 40));
    const ch = [0, 1, 2, 3, 4].map((c) => spline(st.map((q) => q[c]), sub));
    const p = [], i = [], rings = ch[0].length;
    for (let r = 0; r < rings; r++) {
      const x = ch[0][r], w = Math.max(0, ch[1][r]) / 2, h = Math.max(0, ch[2][r]) / 2, cy = ch[3][r], e = 2 / (2 + Math.min(1, Math.max(0, ch[4][r])) * 8);
      for (let j = 0; j < seg; j++) { const t = (j / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); p.push(x, cy + h * Math.sign(s) * Math.pow(Math.abs(s), e), w * Math.sign(c) * Math.pow(Math.abs(c), e)); }
    }
    for (let r = 0; r < rings - 1; r++) for (let j = 0; j < seg; j++) { const a = r * seg + j, b = r * seg + ((j + 1) % seg), c2 = a + seg, d = b + seg; i.push(a, c2, b, b, c2, d); }
    // close both ends with a fan at the section centre
    for (const [r, flip] of [[0, true], [rings - 1, false]]) { const ci = p.length / 3; p.push(ch[0][r], ch[3][r], 0); for (let j = 0; j < seg; j++) { const a = r * seg + j, b = r * seg + ((j + 1) % seg); if (flip) i.push(ci, a, b); else i.push(ci, b, a); } }
    return M(p, i);
  }
  const lathe = (profile, seg) => fromGeometry(new THREE.LatheGeometry((profile || []).slice(0, 200).map((q) => new THREE.Vector2(Math.max(0, +q[0] || 0), +q[1] || 0)), Math.max(6, Math.min(96, seg || 40))));
  const extrude = (outline, depth, holes) => { const sh = new THREE.Shape(); (outline || []).slice(0, 400).forEach((q, k) => (k ? sh.lineTo(+q[0], +q[1]) : sh.moveTo(+q[0], +q[1]))); (holes || []).forEach((h) => { const path = new THREE.Path(); h.forEach((q, k) => (k ? path.lineTo(+q[0], +q[1]) : path.moveTo(+q[0], +q[1]))); sh.holes.push(path); }); const d = depth || 0.1, g = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false, curveSegments: 16 }); g.translate(0, 0, -d / 2); return fromGeometry(g); };
  const sweep = (points, r, seg) => { const pts = (points || []).slice(0, 400).map((q) => new THREE.Vector3(+q[0] || 0, +q[1] || 0, +q[2] || 0)); if (pts.length < 2) return M(); return fromGeometry(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.min(400, pts.length * 8), r || 0.05, Math.max(4, Math.min(32, seg || 12)), false)); };
  const box = (w, h, d) => fromGeometry(new THREE.BoxGeometry(w || 1, h === undefined ? w || 1 : h, d === undefined ? w || 1 : d));
  const cyl = (r1, r2, h, seg) => fromGeometry(new THREE.CylinderGeometry(r1 === undefined ? 0.5 : r1, r2 === undefined ? (r1 === undefined ? 0.5 : r1) : r2, h || 1, Math.max(6, Math.min(96, seg || 32))));
  const sphere = (r, seg) => fromGeometry(new THREE.SphereGeometry(r || 0.5, Math.max(8, Math.min(96, seg || 32)), Math.max(6, Math.min(64, Math.round((seg || 32) * 0.7)))));
  const cone = (r, h, seg) => cyl(0, r, h, seg);
  const torus = (R, r, seg) => fromGeometry(new THREE.TorusGeometry(R || 1, r || 0.2, 16, Math.max(8, Math.min(96, seg || 48))));
  /** OBJ text: "v x y z" and "f a b c [d]" (1-based, a/b/c forms and negative indices allowed). */
  function obj(text) {
    const p = [], i = [];
    String(text || "").split(/\r?\n/).slice(0, 200000).forEach((line) => {
      const t = line.trim().split(/\s+/);
      if (t[0] === "v" && t.length >= 4) p.push(+t[1] || 0, +t[2] || 0, +t[3] || 0);
      else if (t[0] === "f" && t.length >= 4) {
        const n = p.length / 3, idx = t.slice(1).map((v) => { const k = parseInt(v.split("/")[0], 10); return k < 0 ? n + k : k - 1; }).filter((k) => k >= 0 && k < n);
        for (let k = 1; k + 1 < idx.length; k++) i.push(idx[0], idx[k], idx[k + 1]);
      }
    });
    return M(p, i);
  }
  /** A surface from an equation: fn(u, v) -> [x, y, z] with u, v in 0..1 (grids, waves, shells, math surfaces). */
  function surface(fn, uSeg, vSeg, closedU) {
    const nu = Math.max(2, Math.min(256, uSeg || 48)), nv = Math.max(2, Math.min(256, vSeg || 48)), p = [], i = [];
    for (let a = 0; a <= nu; a++) for (let b = 0; b <= nv; b++) { const v = fn(a / nu, b / nv) || [0, 0, 0]; p.push(+v[0] || 0, +v[1] || 0, +v[2] || 0); }
    const row = nv + 1;
    for (let a = 0; a < nu; a++) for (let b = 0; b < nv; b++) { const k = a * row + b; i.push(k, k + row, k + 1, k + 1, k + row, k + row + 1); }
    if (p.length > CAP) throw new Error("surface too large");
    return M(p, i);
  }
  /** Points along an equation: fn(t) -> [x, y, z], t in 0..1. Feed to sweep for springs, coils, backbones, orbits. */
  const curve = (fn, n) => { const out = [], k = Math.max(2, Math.min(2000, n || 120)); for (let j = 0; j <= k; j++) { const v = fn(j / k) || [0, 0, 0]; out.push([+v[0] || 0, +v[1] || 0, +v[2] || 0]); } return out; };
  /** A helix's points about +y: radius, rise per turn, turns, start angle (degrees). */
  const helix = (r, pitch, turns, start) => curve((t) => { const a = ((start || 0) * Math.PI) / 180 + t * (turns || 1) * Math.PI * 2; return [(r || 1) * Math.cos(a), t * (turns || 1) * (pitch || 1), (r || 1) * Math.sin(a)]; }, Math.round(Math.max(24, (turns || 1) * 48)));
  /** A smooth path through points (Catmull-Rom), resampled to n points: for sweeps, rails, cables, muscle fibres. */
  const smoothPath = (points, n) => { const pts = (points || []).slice(0, 400).map((q) => new THREE.Vector3(+q[0] || 0, +q[1] || 0, +q[2] || 0)); if (pts.length < 2) return pts.map((v) => v.toArray()); return new THREE.CatmullRomCurve3(pts).getPoints(Math.max(2, Math.min(1000, n || pts.length * 12))).map((v) => v.toArray()); };
  /** A rope or cable hung from a to b with its middle drooping by sag, radius r. */
  const rope = (a, b, sag, r) => sweep(curve((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - 4 * (sag || 0) * t * (1 - t), a[2] + (b[2] - a[2]) * t], 32), r || 0.02, 10);
  return Object.freeze({ mesh: M, merge, move, scale, rotate, mirror, array, loft, lathe, extrude, sweep, box, cyl, cone, sphere, torus, obj, surface, curve, helix, spline: smoothPath, rope });
})();
function meshGeometry(m) {
  const g = new THREE.BufferGeometry(), n = m.p.length / 3;
  g.setAttribute("position", new THREE.Float32BufferAttribute(m.p, 3));
  if (m.n && m.n.length === m.p.length) { g.setAttribute("normal", new THREE.Float32BufferAttribute(m.n, 3)); return g; }
  if (m.i.length) g.setIndex(m.i.filter((k) => k >= 0 && k < n));
  g.computeVertexNormals();
  return g;
}
// Model-written generators load as blob scripts (allowed by the frame's CSP; no eval): each registers one function, cached by its code.
const PROC_FNS = new Map();
let procSeq = 0;
function loadProc(code) {
  const c = String(code || "").slice(0, 48000);
  if (PROC_FNS.has(c)) { const v = PROC_FNS.get(c); return typeof v === "function" ? Promise.resolve(v) : v === null ? Promise.reject(new Error("the generator has an error")) : v; }
  const key = "g" + ++procSeq, reg = (window.__nxGen = window.__nxGen || {});
  const p = new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob(['window.__nxGen["' + key + '"]=function(K,Math){"use strict";\n' + c + "\n};"], { type: "text/javascript" }));
    const s = document.createElement("script");
    const done = () => { URL.revokeObjectURL(url); s.remove(); };
    s.onload = () => { done(); typeof reg[key] === "function" ? resolve(reg[key]) : reject(new Error("the generator has a syntax error")); };
    s.onerror = () => { done(); reject(new Error("the generator could not load")); };
    s.src = url;
    (document.head || document.documentElement).appendChild(s);
  }).then((fn) => { PROC_FNS.set(c, fn); return fn; }, (e) => { PROC_FNS.set(c, null); throw e; });
  PROC_FNS.set(c, p);
  return p;
}
const loadProcs = (parts) => Promise.all((parts || []).filter((q) => q && q.type === "proc" && q.code).map((q) => loadProc(q.code).catch(() => null)));
/** Run a loaded generator (the frame is sandboxed; failures fall back to a small marker, never break the scene). */
function procMesh(code) {
  const fn = PROC_FNS.get(String(code || "").slice(0, 48000));
  if (typeof fn !== "function") throw new Error(fn === null ? "the generator has an error" : "the generator is still loading");
  const out = fn(KIT, Math);
  if (typeof out === "string") return KIT.obj(out);
  if (Array.isArray(out)) return KIT.merge(out);
  if (out && Array.isArray(out.p)) return out;
  throw new Error("the generator returned no mesh");
}
NX3D.kit = KIT;

const geomKeyOf = (ps) => JSON.stringify([ps.type, ps.size, ps.points, ps.depth, ps.closed, ps.up, ps.noise, ps.bevel, ps.edit, ps.base, ps.sdf, ps.res, ps.smooth, ps.extent, ps.holes, ps.svg, ps.stations, ps.sections, ps.bands, ps.arches, ps.caps, ps.crease, ps.mono, ps.steps, ps.code, ps.obj, ps.vertices, ps.faces, ps.type === "arrow" ? ps.dir && Math.hypot(ps.dir[0], ps.dir[1], ps.dir[2]) : 0, quality]);
function geometryOf(ps) {
  // Everything that shapes the geometry is in the key (two lofts, generators or custom meshes must never share one shape).
  const key = geomKeyOf(ps);
  // a generator still loading gets a marker that is never cached (the real shape replaces it once loaded)
  if (ps.type === "proc" && typeof PROC_FNS.get(String(ps.code || "").slice(0, 48000)) !== "function") return buildGeometry(ps);
  let g = GEOS.get(key);
  if (!g) { g = buildGeometry(ps); GEOS.set(key, g); }
  return g;
}
function buildGeometry(ps) {
  const a = ps.size || [];
  const n = (i, d) => clamp(a[i] === undefined ? d : a[i], 0.001, 80);
  if (ps.noise && ["sphere", "cylinder", "capsule", "cone", "torus"].includes(ps.type)) {
    const g = buildGeometry({ ...ps, noise: null });
    return displace(g, ps.noise);
  }
  switch (ps.type) {
    case "ribbon": {
      // A band swept along a path: size [width, thickness]. Built from four strips (top, bottom, two edges) plus end caps, so its
      // edges stay crisp and the riding surface (the up side) is smooth along its length.
      const pts = ps.points && ps.points.length > 1 ? ps.points : [[-1, 0, 0], [1, 0, 0]];
      const F = pathFrames(pts, ps.up, clamp(pts.length * 10, 40, 400));
      const w = n(0, 2) / 2, th = n(1, 0.12);
      const pos = [], idx = [];
      const corners = (i) => { const S = new THREE.Vector3().crossVectors(F.T[i], F.U[i]).normalize(); const P = F.P[i], U = F.U[i]; return [P.clone().addScaledVector(S, w), P.clone().addScaledVector(S, -w), P.clone().addScaledVector(S, -w).addScaledVector(U, -th), P.clone().addScaledVector(S, w).addScaledVector(U, -th)]; };
      const ring = []; for (let i = 0; i <= F.samples; i++) ring.push(corners(i));
      const strip = (a, b) => { const base = pos.length / 3; for (let i = 0; i <= F.samples; i++) { const A = ring[i][a], B = ring[i][b]; pos.push(A.x, A.y, A.z, B.x, B.y, B.z); } for (let i = 0; i < F.samples; i++) { const k = base + i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); } };
      strip(0, 1); strip(1, 2); strip(2, 3); strip(3, 0);
      for (const i of [0, F.samples]) { const base = pos.length / 3; for (const c of ring[i]) pos.push(c.x, c.y, c.z); idx.push(base, base + 1, base + 2, base, base + 2, base + 3); }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    }
    case "pipe": {
      const outer = n(0, 0.5), inner = Math.min(outer * 0.99, n(1, 0.375)), h = n(2, 1) / 2;
      const profile = [[inner, -h], [outer, -h], [outer, h], [inner, h], [inner, -h]];
      return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg(80, outer));
    }
    case "screw": {
      // Derive a single closed mesh. A helical radial profile joins the hex head at the shoulder.
      const radius = n(0, 0.16), length = n(1, 1.2), pitch = n(2, radius * 1.25), head = n(3, radius * 1.8);
      const height = radius * 0.65, bottom = -(length + height) / 2, shoulder = bottom + length;
      const count = 60, levels = Math.ceil(length / pitch * 16);
      const positions = [], indices = [];
      const ring = (y, radiusAt) => {
        const base = positions.length / 3;
        for (let i = 0; i < count; i++) {
          const theta = i / count * Math.PI * 2, r = radiusAt(theta);
          positions.push(r * Math.cos(theta), y, r * Math.sin(theta));
        }
        if (base) for (let i = 0; i < count; i++) {
          const j = (i + 1) % count, a = base - count + i, b = base - count + j;
          indices.push(a, base + i, b, b, base + i, base + j);
        }
        return base;
      };
      for (let i = 0; i <= levels; i++) {
        const y = i / levels * length, fade = Math.min(1, y / pitch * 3, (length - y) / pitch * 2);
        ring(bottom + y, (theta) => {
          const phase = theta / (2 * Math.PI) - y / pitch;
          const tooth = Math.min(1, Math.max(0, 2.1 - 5 * Math.abs(phase - Math.round(phase))));
          return radius * (0.83 + 0.17 * tooth * fade);
        });
      }
      const hex = (theta) => head * Math.cos(Math.PI / 6) / Math.cos(theta % (Math.PI / 3) - Math.PI / 6);
      ring(shoulder, hex);
      const top = ring(shoulder + height, hex);
      for (const [start, y, upper] of [[0, bottom, false], [top, shoulder + height, true]]) {
        const center = positions.length / 3;
        positions.push(0, y, 0);
        for (let i = 0; i < count; i++) {
          const a = start + i, b = start + (i + 1) % count;
          indices.push(center, upper ? b : a, upper ? a : b);
        }
      }
      const solid = new THREE.BufferGeometry();
      solid.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      solid.setIndex(indices);
      solid.computeVertexNormals();
      return solid;
    }
    case "spring": {
      const radius = n(0, 0.5), wire = n(1, 0.03), height = n(2, 1), turns = n(3, 6);
      class Helix extends THREE.Curve {
        getPoint(u, target = new THREE.Vector3()) {
          const angle = u * turns * 2 * Math.PI;
          return target.set(radius * Math.cos(angle), height * (u - 0.5), radius * Math.sin(angle));
        }
      }
      const curve = new Helix(), segments = Math.ceil(turns * 24);
      const radialSegments = 12;
      const tube = new THREE.TubeGeometry(curve, segments, wire, radialSegments, false);
      const position = Array.from(tube.attributes.position.array);
      const normal = Array.from(tube.attributes.normal.array);
      const indices = Array.from(tube.index.array);
      for (const end of [0, 1]) {
        const center = curve.getPoint(end);
        const axis = curve.getTangent(end).normalize().multiplyScalar(end ? 1 : -1);
        const start = position.length / 3, ring = end * segments * (radialSegments + 1);
        position.push(...center.toArray()); normal.push(...axis.toArray());
        for (let i = 0; i < radialSegments; i++) {
          const at = (ring + i) * 3;
          position.push(position[at], position[at + 1], position[at + 2]); normal.push(...axis.toArray());
        }
        const offset = (i) => new THREE.Vector3().fromArray(position, (start + 1 + i) * 3).sub(center);
        const forward = offset(0).cross(offset(1)).dot(axis) > 0;
        for (let i = 0; i < radialSegments; i++) {
          const a = start + 1 + i, b = start + 1 + ((i + 1) % radialSegments);
          indices.push(start, forward ? a : b, forward ? b : a);
        }
      }
      tube.dispose();
      const solid = new THREE.BufferGeometry();
      solid.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
      solid.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
      solid.setIndex(indices);
      return solid;
    }
    case "tube": {
      const pts = (ps.points && ps.points.length > 1 ? ps.points : [[0, 0, 0], [1, 0, 0]]).slice(0, 40).map((q) => new THREE.Vector3(clamp(q[0], -60, 60), clamp(q[1], -60, 60), clamp(q[2] || 0, -60, 60)));
      const curve = new THREE.CatmullRomCurve3(pts, !!ps.closed, "catmullrom", 0.5);
      return new THREE.TubeGeometry(curve, clamp(pts.length * 14, 24, 480), n(0, 0.05), 10, !!ps.closed);
    }
    case "arrow": {
      const d = vec(ps.dir, [0, 1, 0]);
      return arrowGeometry(clamp(Math.hypot(d[0], d[1], d[2]), 0.05, 40), n(0, 0.04));
    }
    case "box": {
      // Soft edges by default: they catch light, and nothing real has a razor edge. bevel 0 keeps it sharp.
      const w = n(0, 1), h = n(1, 1), d = n(2, 1), k = ps.bevel === undefined ? 0.14 : ps.bevel;
      const r = Math.min(Math.min(w, h, d) * 0.5 * clamp(k, 0, 1) * 1.6, 0.18);
      return r > 0.004 ? new RoundedBoxGeometry(w, h, d, quality < 0.8 ? 1 : 3, r) : new THREE.BoxGeometry(w, h, d);
    }
    case "cylinder": return new THREE.CylinderGeometry(n(0, 0.5), n(1, 0.5), n(2, 1), seg(40, Math.max(n(0, 0.5), n(1, 0.5))));
    case "cone": return new THREE.ConeGeometry(n(0, 0.5), n(1, 1), seg(40, n(0, 0.5)));
    case "torus": return new THREE.TorusGeometry(n(0, 1), n(1, 0.2), seg(20, n(1, 0.2)), seg(72, n(0, 1)));
    case "mesh": {
      // Real polygon-mesh editing: a tagged base primitive plus an edit stack (loopcut, bevel, subdivide, extrude, inset).
      const b = ps.base || {};
      const mm = MESHKIT.buildMesh({ prim: b.type === "cylinder" ? "cylinder" : "box", size: b.size }, ps.edit);
      const arr = MESHKIT.meshToArrays(mm, 35);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(arr.positions, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(arr.normals, 3));
      g.computeBoundingSphere();
      return g;
    }
    case "sdf": {
      // A solid described as a graph (primitives, booleans, blends, modifiers): compile it, mesh it with Surface Nets, smooth shading from the gradient.
      const profile = SDF.profileCut(ps.sdf, Math.round((ps.res || 48) * quality));
      if (profile) {
        const indexed = new THREE.BufferGeometry();
        indexed.setAttribute("position",new THREE.BufferAttribute(profile.positions,3));
        indexed.setIndex(new THREE.BufferAttribute(profile.indices,1));
        const flat = indexed.toNonIndexed();
        flat.computeVertexNormals(); flat.computeBoundingSphere();
        return flat;
      }
      // Hard booleans of polyhedral primitives: an exact solid (sharp rims, flat faces, true holes), shaded with crease-aware normals.
      if (ps.exact !== false) {
        const ex = CSG.exactSdf(ps.sdf, { quality: Math.max(0.35, quality) });
        if (ex && ex.closed !== false && ex.i.length <= 3 * CSG.CSG_LIMITS.maxPolygons * 2) {
          const arr = CSG.creaseArrays(ex, ps.crease || 35);
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.BufferAttribute(arr.positions, 3));
          g.setAttribute("normal", new THREE.BufferAttribute(arr.normals, 3));
          g.computeBoundingSphere();
          return g;
        }
      }
      const f = SDF.compileSdf(ps.sdf);
      const m = SDF.meshSdf(f, { res: Math.round((ps.res || 48) * quality), smooth: ps.smooth === undefined ? 1 : ps.smooth, extent: ps.extent || 3, domain: SDF.sdfAabb(ps.sdf) });
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(m.normals, 3));
      g.setIndex(new THREE.BufferAttribute(m.indices, 1));
      g.computeBoundingSphere();
      return g;
    }
    case "capsule": return new THREE.CapsuleGeometry(n(0, 0.3), n(1, 1), Math.max(3, Math.round(8 * quality)), seg(20, n(0, 0.3)));
    case "plane": return new THREE.PlaneGeometry(n(0, 1), n(1, 1));
    case "ring": return new THREE.RingGeometry(n(0, 0.5), n(1, 1), seg(72, n(1, 1)));
    case "lathe": {
      const pts = (ps.points || [[0, 0], [1, 0], [1, 1], [0, 1]]).slice(0, 40).map((q) => new THREE.Vector2(clamp(q[0], 0, 60), clamp(q[1], -60, 60)));
      return new THREE.LatheGeometry(pts, seg(56, 1));
    }
    case "extrude": {
      // A 2D sketch made solid: an outline (points, or an SVG path with any curves and nested holes), optional holes, optional rounded edges.
      const depth = clamp(ps.depth === undefined ? 0.5 : ps.depth, 0.01, 40);
      let shapes = [];
      if (typeof ps.svg === "string" && ps.svg) {
        try { const data = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${ps.svg.replace(/"/g, "")}"/></svg>`); data.paths.forEach((p) => { shapes.push(...SVGLoader.createShapes(p)); }); } catch (e) { shapes = []; }
        // SVG y points down: flip so the sketch reads the same way up as the points form
        shapes = shapes.map((sh) => { const pts = sh.getPoints(24).map((v) => new THREE.Vector2(v.x, -v.y)); const out = new THREE.Shape(pts); out.holes = sh.holes.map((h) => new THREE.Path(h.getPoints(24).map((v) => new THREE.Vector2(v.x, -v.y)))); return out; });
      }
      if (!shapes.length) {
        const pts = (ps.points || [[0, 0], [1, 0], [1, 1], [0, 1]]).slice(0, 120);
        const shape = new THREE.Shape();
        pts.forEach((q, i) => (i ? shape.lineTo(clamp(q[0], -60, 60), clamp(q[1], -60, 60)) : shape.moveTo(clamp(q[0], -60, 60), clamp(q[1], -60, 60))));
        (ps.holes || []).slice(0, 24).forEach((h) => { const path = new THREE.Path(); h.forEach((q, i) => (i ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1]))); path.closePath(); shape.holes.push(path); });
        shapes = [shape];
      }
      const bev = ps.bevel ? clamp(ps.bevel, 0, Math.min(0.5, depth * 0.45)) : 0;
      const g = new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelSegments: bev > 0 ? 3 : 0, curveSegments: 24 });
      g.translate(0, 0, -depth / 2);
      return g;
    }
    case "gear": {
      // A spur gear: N trapezoid teeth around the pitch circle (module m = 2r/N), root 1.25 m below it, tip m above, a round bore.
      const r = n(0, 0.5), thick = n(1, 0.12), N = Math.round(clamp((ps.size && ps.size[2]) || 16, 6, 120)), bore = clamp((ps.size && ps.size[3]) || 0, 0, r * 0.7);
      const m = (2 * r) / N, ra = r + m, rr = Math.max(r * 0.3, r - 1.25 * m), shape = new THREE.Shape();
      for (let i = 0; i < N; i++) {
        const a0 = (i / N) * Math.PI * 2, step = (Math.PI * 2) / N;
        const pts = [[rr, a0], [rr, a0 + step * 0.1], [ra, a0 + step * 0.28], [ra, a0 + step * 0.47], [rr, a0 + step * 0.65], [rr, a0 + step]];
        pts.forEach(([rad, a], k) => { const x = Math.cos(a) * rad, y = Math.sin(a) * rad; if (i === 0 && k === 0) shape.moveTo(x, y); else shape.lineTo(x, y); });
      }
      if (bore > 0) { const hole = new THREE.Path(); hole.absarc(0, 0, bore, 0, Math.PI * 2, true); shape.holes.push(hole); }
      const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelSize: Math.min(m * 0.12, thick * 0.2), bevelThickness: Math.min(m * 0.12, thick * 0.2), bevelSegments: 2, curveSegments: 8 });
      g.translate(0, 0, -thick / 2);
      return g;
    }
    case "loft": return ps.sections ? meshGeometry(creasedNormals(sectionLoft(ps.sections, ps), ps.crease === undefined ? 28 : ps.crease)) : meshGeometry(KIT.loft(ps.stations, { seg: 40, smooth: 6 }));
    case "obj": return meshGeometry(KIT.obj(ps.obj));
    case "proc": {
      // A failed generator draws nothing (never a stand-in shape); the failure is reported on the scene's error channel.
      try { return meshGeometry(procMesh(ps.code)); } catch (e) { const g = new THREE.BufferGeometry(); g.userData = { error: { code: "generator-failed", id: ps.id, message: String(e && e.message || e).slice(0, 160) } }; return g; }
    }
    case "polymesh": {
      // A custom mesh written point by point: vertices and faces (quads are split into two triangles).
      const vs = (ps.vertices || []).slice(0, 12000), idx = [];
      (ps.faces || []).slice(0, 24000).forEach((f) => { if (f.length === 3) idx.push(f[0], f[1], f[2]); else if (f.length === 4) idx.push(f[0], f[1], f[2], f[0], f[2], f[3]); });
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(vs.flatMap((v) => [clamp(v[0], -200, 200), clamp(v[1], -200, 200), clamp(v[2], -200, 200)]), 3));
      g.setIndex(idx.filter((i) => i >= 0 && i < vs.length));
      g.computeVertexNormals();
      return g;
    }
    default: return new THREE.SphereGeometry(n(0, 1), seg(40, n(0, 1)), seg(28, n(0, 1)));
  }
}

const DEG = Math.PI / 180;
// A stream: many small particles flowing along ONE path (blood through a heart, current in a wire, packets on a cable, water in a pipe).
// One instanced draw call; the path is stored once. size = [particle radius, count]; anim travel gives the speed; at rest they are spread evenly.
function streamMesh(ps, materials) {
  const pts = (ps.points && ps.points.length > 1 ? ps.points : [[0, 0, 0], [1, 0, 0]]).slice(0, 40).map((q) => new THREE.Vector3(clamp(q[0], -60, 60), clamp(q[1], -60, 60), clamp(q[2] || 0, -60, 60)));
  const curve = new THREE.CatmullRomCurve3(pts, !!ps.closed, "centripetal");
  const size = Array.isArray(ps.size) ? ps.size : [];
  const r = clamp(size[0] > 0 ? size[0] : 0.06, 0.005, 2), count = Math.round(clamp(size[1] > 0 ? size[1] : 12, 1, 80));
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(r, 16, 12), makeMaterial(ps, materials).clone(), count);
  const m4 = new THREE.Matrix4(), v = new THREE.Vector3();
  for (let i = 0; i < count; i++) { curve.getPointAt(i / count, v); mesh.setMatrixAt(i, m4.makeTranslation(v.x, v.y, v.z)); }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingBox(); mesh.computeBoundingSphere();
  mesh.frustumCulled = false; // the particles move; the box above stays the path's box (labels and framing use it)
  mesh.userData.stream = { curve, count, m4, v };
  return mesh;
}

function buildPart(ps, index, materials) {
  const mesh = ps.type === "stream" ? streamMesh(ps, materials) : new THREE.Mesh(geometryOf(ps), makeMaterial(ps, materials).clone());
  const p = vec(ps.pos);
  mesh.position.set(p[0], p[1], p[2]);
  if (Array.isArray(ps.quat) && ps.quat.length === 4) mesh.quaternion.fromArray(ps.quat).normalize();
  else { const r = Array.isArray(ps.rot) && ps.rot.length >= 3 ? ps.rot.map((v) => (Number.isFinite(+v) ? +v : 0)) : [0, 0, 0]; mesh.rotation.set(r[0] * DEG, r[1] * DEG, r[2] * DEG); }
  if (ps.type === "arrow" && Array.isArray(ps.dir)) {
    const d = new THREE.Vector3(...vec(ps.dir, [0, 1, 0])).normalize();
    mesh.quaternion.multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d));
  }
  const s = ps.scale;
  // A negative scale is a mirror (the operator stack uses it): keep the sign, clamp only the magnitude.
  const sc = (v) => { const n = Number.isFinite(+v) ? +v : 1; return (n < 0 ? -1 : 1) * clamp(Math.abs(n), 0.01, 50); };
  if (Array.isArray(s)) mesh.scale.set(sc(s[0]), sc(s[1]), sc(s[2]));
  else if (s !== undefined) mesh.scale.setScalar(sc(s));
  // A mirrored part (negative scale) flips its winding; draw both sides so it never turns inside-out.
  if (mesh.scale.x * mesh.scale.y * mesh.scale.z < 0 && mesh.material.side !== THREE.DoubleSide) { mesh.material.side = THREE.DoubleSide; mesh.material.needsUpdate = true; }
  if ((ps.type === "ribbon" || ps.type === "polymesh" || ps.type === "proc" || ps.type === "obj") && mesh.material.side !== THREE.DoubleSide) { mesh.material.side = THREE.DoubleSide; mesh.material.needsUpdate = true; }
  const node = new THREE.Group();
  // A pivot makes `spin` turn about a point other than the part's centre (a propeller hub, a wheel axle).
  let pivotG = null;
  if (Array.isArray(ps.pivotLocal) || Array.isArray(ps.anim?.pivot)) {
    pivotG = new THREE.Group();
    if (Array.isArray(ps.pivotLocal)) {
      pivotG.position.fromArray(vec(ps.pivotLocal)).multiply(mesh.scale).applyQuaternion(mesh.quaternion).add(mesh.position);
    } else pivotG.position.fromArray(vec(ps.anim.pivot));
    mesh.position.sub(pivotG.position);
    node.add(pivotG); pivotG.add(mesh);
  } else node.add(mesh);
  const id = String(ps.id || "part-" + (index + 1));
  node.userData = { id, type: ps.type, entity: ps.entity, fixed: ps.role === "ground", group: String(ps.group || id), parent: ps.parent || null, level: ps.level || 0, label: ps.label || "", desc: ps.desc || "", anim: ps.anim || null, mesh, pivot: pivotG, base: mesh.position.clone(), baseScale: mesh.scale.clone() };
  mesh.userData.node = node;
  return node;
}

// ------------------------------------------------------------------ asset library (parametric, deterministic)
const A = NX3D.assets;
A.rocket = () => {
  const parts = [
    { id: "body", group: "body", label: "Fuselage", type: "cylinder", size: [0.62, 0.62, 3.2], pos: [0, 2.2, 0], material: "white" },
    { id: "stripe", group: "body", type: "cylinder", size: [0.64, 0.64, 0.22], pos: [0, 1.4, 0], material: "red" },
    { id: "nose", group: "nose", label: "Nose cone", type: "cone", size: [0.62, 1.6], pos: [0, 4.6, 0], material: "red" },
    { id: "window", group: "window", label: "Window", type: "sphere", size: [0.24], pos: [0, 3.2, 0.56], scale: [1, 1, 0.45], material: "glass" },
    { id: "engine", group: "engine", label: "Engine", type: "cylinder", size: [0.42, 0.62, 0.7], pos: [0, 0.25, 0], material: "metal" },
    { id: "fin-1", group: "fins", label: "Fins", type: "box", size: [0.09, 1.2, 0.95], pos: [0.78, 0.9, 0], rot: [0, 0, 0], material: "red" },
    { id: "fin-2", group: "fins", type: "box", size: [0.09, 1.2, 0.95], pos: [-0.39, 0.9, 0.675], rot: [0, 120, 0], material: "red" },
    { id: "fin-3", group: "fins", type: "box", size: [0.09, 1.2, 0.95], pos: [-0.39, 0.9, -0.675], rot: [0, 240, 0], material: "red" },
    { id: "booster-1", group: "boosters", label: "Boosters", type: "capsule", size: [0.25, 1.8], pos: [1.0, 1.7, 0], material: "white" },
    { id: "booster-2", group: "boosters", type: "capsule", size: [0.25, 1.8], pos: [-1.0, 1.7, 0], material: "white" },
    { id: "flame", group: "exhaust", label: "Exhaust", type: "cone", size: [0.5, 2.2], pos: [0, -1.1, 0], rot: [180, 0, 0], shader: "flame", from: -1, to: 1.1, anim: { type: "pulse", amp: 0.12, speed: 14 } },
  ];
  return { parts, root: { type: "bob", amp: 0.12, speed: 1.6 }, view: "iso", floor: false };
};
A.planet = (p) => {
  const parts = [
    { id: "surface", group: "surface", label: "Surface", type: "sphere", size: [2], shader: "planet", radius: 2, seed: p.seed || 3, ...(p.color ? { land: p.color } : {}), anim: { type: "spin", axis: "y", speed: 0.12 } },
    { id: "clouds", group: "clouds", label: "Clouds", type: "sphere", size: [2.03], shader: "clouds", anim: { type: "spin", axis: "y", speed: 0.17 } },
    { id: "atmosphere", group: "atmosphere", label: "Atmosphere", type: "sphere", size: [2.2], shader: "atmosphere", color: p.glow || "#6ab7ff" },
    { id: "moon", group: "moon", label: "Moon", type: "sphere", size: [0.42], pos: [3.9, 0.35, 0], material: "aluminium", noise: { amp: 0.03, freq: 5, seed: 2 }, anim: { type: "orbit", radius: 3.9, speed: 0.3, y: 0.35 } },
  ];
  if (p.ring) parts.push({ id: "ring", group: "ring", label: "Ring", type: "ring", size: [2.8, 4.3], rot: [-72, 0, 0], material: "gold" });
  return { parts, view: "iso", floor: false, always: true };
};
A["solar-system"] = () => {
  const bodies = [["mercury", 0.22, 3.0, 1.6, "#b0b0b8"], ["venus", 0.4, 4.2, 1.17, "#e8b46a"], ["earth", 0.44, 5.5, 1.0, "#3b82f6"], ["mars", 0.3, 6.7, 0.8, "#e06a4a"], ["jupiter", 0.95, 8.8, 0.45, "#d9a066"]];
  const parts = [{ id: "sun", group: "sun", label: "Sun", type: "sphere", size: [1.5], shader: "flame", from: -1.5, to: 1.5, color: "#ffb02e" }, { id: "sun-core", group: "sun", type: "sphere", size: [1.25], material: "emissive", color: "#ffd25a" }];
  bodies.forEach(([id, r, orbit, speed, c], i) => {
    parts.push({ id: "orbit-" + id, group: id, type: "ring", size: [orbit - 0.02, orbit + 0.02], rot: [-90, 0, 0], material: "dark", color: "#3a4256" });
    parts.push({ id, group: id, label: id[0].toUpperCase() + id.slice(1), type: "sphere", size: [r], pos: [orbit, 0, 0], color: c, anim: { type: "orbit", radius: orbit, speed: speed * 0.5, phase: i * 1.3 } });
  });
  return { parts, view: "top", floor: false, always: true };
};
A.atom = (p) => {
  const parts = [];
  const nuc = [[0.18, 0.1, 0.1], [-0.15, 0.2, -0.1], [0.05, -0.2, 0.18], [-0.1, -0.12, -0.2], [0.2, -0.05, -0.15], [-0.22, 0.02, 0.15]];
  nuc.forEach((q, i) => parts.push({ id: "nucleon-" + (i + 1), group: "nucleus", label: i === 0 ? "Nucleus" : "", type: "sphere", size: [0.3], pos: q, material: i % 2 ? "blue" : "red" }));
  const n = clamp(p.electrons || 3, 1, 4);
  for (let i = 0; i < n; i++) {
    const tilt = [0, 60, -60, 30][i];
    parts.push({ id: "orbit-" + (i + 1), group: "orbit-" + (i + 1), type: "torus", size: [2.2 + i * 0.5, 0.012], rot: [90 + tilt * 0.5, tilt, 0], material: "metal", color: "#7f8aa3" });
    parts.push({ id: "electron-" + (i + 1), group: "electron-" + (i + 1), label: i === 0 ? "Electron" : "", type: "sphere", size: [0.14], material: "emissive", color: "#7dd3fc", anim: { type: "orbit", plane: "xy", rot: [90 + tilt * 0.5, tilt, 0], radius: 2.2 + i * 0.5, speed: 1.2 - i * 0.18, phase: i * 2.1 } });
  }
  return { parts, view: "iso", floor: false, always: true };
};
A["gear-train"] = (p) => {
  // Use the gear primitive. The generic extrusion path clips long profiles
  // at 120 points, which used to remove every tooth after the 24th.
  const teeth = clamp(Math.round(p.teeth || 16), 8, 40);
  const driven = clamp(Math.round(p.driven || teeth * 0.625), 6, 40);
  const pitch = 1.5 / Math.max(teeth, driven);
  const speed = p.rpm == null ? 0.7 : clamp(p.rpm, -60, 60) * Math.PI / 30;
  const pair = (id, label, n, side, phase, rate, material) => {
    const r = n * pitch, pos = [side * r, 0, 0], group = "gear-" + id;
    const bore = Math.min(0.18, r * 0.35);
    const anim = { type: "spin", axis: "z", speed: rate };
    return [
      { id: group, group, label, type: "gear", size: [r, 0.4, n, bore], pos, rot: [0, 0, phase], material, anim },
      { id: "axle-" + id, group, type: "cylinder", size: [bore, bore, 0.9], pos, rot: [90, 0, 0], material: "dark", anim },
    ];
  };
  // The primitive centres each tooth at 0.375 of a pitch. Face a tooth
  // towards +X on the driver and a gap towards -X on the driven gear.
  const [a, shaftA] = pair("a", "Driver gear", teeth, -1, -0.375 * 360 / teeth, speed, "metal");
  const [b, shaftB] = pair("b", "Driven gear", driven, 1, 180 - 0.875 * 360 / driven, -speed * teeth / driven, "gold");
  return { parts: [a, b, shaftA, shaftB], view: "front", floor: false, always: true };
};
A.dna = () => {
  const parts = [], steps = 22, turns = 2.2, height = 7;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1), ang = t * turns * Math.PI * 2, y = (t - 0.5) * height, r = 0.9;
    const ax = Math.cos(ang) * r, az = Math.sin(ang) * r;
    parts.push({ id: "strand-a-" + i, group: "strand-a", label: i === 0 ? "Strand" : "", type: "sphere", size: [0.17], pos: [ax, y, az], material: "blue" });
    parts.push({ id: "strand-b-" + i, group: "strand-b", type: "sphere", size: [0.17], pos: [-ax, y, -az], material: "pink" });
    parts.push({ id: "rung-" + i, group: "rungs", label: i === 0 ? "Base pair" : "", type: "cylinder", size: [0.045, 0.045, r * 2], pos: [0, y, 0], rot: [0, -ang / DEG, 90], material: "white" });
  }
  return { parts, root: { type: "spin", axis: "y", speed: 0.5 }, view: "front", floor: false, always: true };
};
A.system = (p) => {
  const KIND = { client: "teal", api: "blue", service: "purple", db: "orange", cache: "red", queue: "yellow", cdn: "green", lb: "pink" };
  const nodes = (p.nodes && p.nodes.length ? p.nodes : [{ id: "client", label: "Client", kind: "client", layer: 0 }, { id: "api", label: "API", kind: "api", layer: 1 }, { id: "db", label: "Database", kind: "db", layer: 2 }]).slice(0, 14);
  const edges = (p.edges && p.edges.length ? p.edges : [["client", "api"], ["api", "db"]]).slice(0, 24);
  const layers = {};
  nodes.forEach((n, i) => { const l = n.layer === undefined ? i : n.layer; (layers[l] = layers[l] || []).push(n); });
  const keys = Object.keys(layers).map(Number).sort((a, b) => a - b);
  const pos = {}, parts = [];
  keys.forEach((l, li) => layers[l].forEach((n, i, arr) => { pos[n.id] = [(li - (keys.length - 1) / 2) * 3.4, ((arr.length - 1) / 2 - i) * 1.9, 0]; }));
  nodes.forEach((n) => {
    parts.push({ id: n.id, group: n.id, label: n.label || n.id, type: "box", size: [1.8, 0.95, 0.9], pos: pos[n.id], material: KIND[n.kind] || "metal" });
  });
  edges.forEach(([a, b], i) => {
    if (!pos[a] || !pos[b]) return;
    const pa = pos[a], pb = pos[b], dx = pb[0] - pa[0], dy = pb[1] - pa[1], len = Math.hypot(dx, dy);
    parts.push({ id: "link-" + i, group: "links", type: "cylinder", size: [0.035, 0.035, len], pos: [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, 0], rot: [0, 0, Math.atan2(dy, dx) / DEG - 90], material: "dark", color: "#5b657d" });
    parts.push({ id: "packet-" + i, group: "packets", type: "sphere", size: [0.11], pos: pa, material: "emissive", color: "#7dd3fc", anim: { type: "travel", from: pa, to: pb, speed: 0.45, phase: (i * 0.37) % 1 } });
  });
  return { parts, view: "front", floor: false, always: true, labelsAlways: true };
};


// ---- math, ML and physics assets. They return live objects plus hooks: onVars(scope) when a slider moves, frame(t, dt, scope) every tick, hud(scope) for a readout.
const stdMat = (color, o) => new THREE.MeshStandardNodeMaterial({ color, roughness: 0.45, metalness: 0.1, ...(o || {}) });
function arrowMesh(dir, color, r) {
  const g = arrowGeometry(Math.hypot(dir[0], dir[1], dir[2]) || 1, r || 0.03);
  const m = new THREE.Mesh(g, stdMat(color));
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dir[0], dir[1], dir[2]).normalize());
  return m;
}
function axesObjects(R, labels) {
  const L = R * 1.15;
  return [
    { id: "axis-x", group: labels[0], label: labels[0], object: arrowMesh([L, 0, 0], 0xf87171, 0.03) },
    { id: "axis-y", group: labels[2], label: labels[2], object: arrowMesh([0, L * 0.9, 0], 0x4ade80, 0.03) },
    { id: "axis-z", group: labels[1], label: labels[1], object: arrowMesh([0, 0, L], 0x60a5fa, 0.03) },
  ];
}
function tubeMesh(points, radius, color, emissive) {
  const curve = new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, "catmullrom", 0.5);
  const geo = new THREE.TubeGeometry(curve, clamp(points.length * 6, 24, 600), radius, 8, false);
  const mat = stdMat(color, emissive ? { emissive: new THREE.Color(color), emissiveIntensity: 0.9 } : undefined);
  return new THREE.Mesh(geo, mat);
}
const makeFn = (src, fallback) => compileExpr(src) || compileExpr(fallback);

A.surface = (p) => {
  const f = makeFn(p.expr || "sin(sqrt(x^2+y^2))*1.6", "0");
  const R = clamp(p.range === undefined ? 5 : p.range, 0.5, 30), res = Math.round(clamp(p.res || 56, 12, 96)), k = clamp(p.scale === undefined ? 1 : p.scale, 0.05, 20);
  const geo = new THREE.PlaneGeometry(R * 2, R * 2, res, res); geo.rotateX(-Math.PI / 2);
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05, side: THREE.DoubleSide }));
  const wire = new THREE.Mesh(geo, new THREE.MeshBasicNodeMaterial({ wireframe: true, color: 0xffffff, transparent: true, opacity: 0.12 }));
  const refresh = (scope) => {
    const pos = geo.attributes.position, col = geo.attributes.color, sc = Object.assign({}, scope), ys = new Float32Array(pos.count);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < pos.count; i++) { sc.x = pos.getX(i); sc.y = pos.getZ(i); ys[i] = f(sc) * k; if (ys[i] < lo) lo = ys[i]; if (ys[i] > hi) hi = ys[i]; }
    const span = hi - lo || 1;
    for (let i = 0; i < pos.count; i++) { pos.setY(i, ys[i]); const c = ramp((ys[i] - lo) / span, p.colormap || "viridis"); col.setXYZ(i, c[0], c[1], c[2]); }
    pos.needsUpdate = true; col.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
  };
  refresh({});
  const label = p.label || "z = f(x, y)";
  return { floor: false, objects: [{ id: "surface", group: "surface", label, object: mesh }, { id: "grid", group: "surface", object: wire }, ...axesObjects(R, p.axes || ["x", "y", "f(x, y)"])], onVars: refresh, view: "iso", always: false };
};

A.curve = (p) => {
  const R = 4;
  const build = (scope) => {
    let pts;
    if (Array.isArray(p.points) && p.points.length > 1) pts = p.points;
    else {
      const fx = makeFn(p.x || "cos(t)*2", "0"), fy = makeFn(p.y || "t/3", "0"), fz = makeFn(p.z || "sin(t)*2", "0");
      const t0 = p.t ? p.t[0] : 0, t1 = p.t ? p.t[1] : Math.PI * 4, sc = Object.assign({}, scope);
      pts = Array.from({ length: 64 }, (_, i) => { sc.t = t0 + ((t1 - t0) * i) / 63; return [fx(sc), fy(sc), fz(sc)]; });
    }
    return pts;
  };
  let pts = build({}), mesh = tubeMesh(pts, clamp(p.radius || 0.07, 0.01, 0.4), colorOf(p.color, THEME.primary).getHex(), true);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 24, 16), new THREE.MeshBasicNodeMaterial({ color: 0xffffff }));
  const objs = [{ id: "curve", group: "curve", label: p.label || "Curve", object: mesh }, { id: "head", group: "head", label: "Moving point", object: head }, ...(p.axes === false ? [] : axesObjects(R, p.axisLabels || ["x", "z", "y"]))];
  const place = (u) => { const q = catmullRom(pts, u); head.position.set(q[0], q[1], q[2]); };
  return { floor: false,
    objects: objs,
    onVars: (scope) => { pts = build(scope); const old = mesh.geometry; mesh.geometry = tubeMesh(pts, clamp(p.radius || 0.07, 0.01, 0.4), 0, false).geometry; old.dispose(); },
    frame: (t) => { const u = Math.min(1, ((t * 0.28) % 1.5) / 1.2); mesh.geometry.setDrawRange(0, Math.floor(mesh.geometry.index.count * Math.max(0.02, u))); place(u); },
    view: "iso", always: true,
  };
};

A.scatter = (p) => {
  const clusters = (p.clusters && p.clusters.length ? p.clusters : [
    { label: "Cluster A", center: [-2, 0.6, 0], spread: 0.55, count: 70, color: "primary" },
    { label: "Cluster B", center: [2, -0.2, 1], spread: 0.6, count: 70, color: "#34d399" },
    { label: "Cluster C", center: [0, 1.8, -1.5], spread: 0.5, count: 70, color: "#fbbf24" }]).slice(0, 6);
  const objs = [], seed = p.seed | 0;
  clusters.forEach((c, i) => {
    const count = Math.round(clamp(c.count || 60, 5, 140)), r = rng(seed + 11 + i * 101), center = vec(c.center);
    const inst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 14, 10), stdMat(colorOf(c.color, THEME.primary.getHex()), { roughness: 0.35 }), count);
    const m = new THREE.Matrix4(), s = clamp(c.spread || 0.5, 0.05, 3);
    for (let k = 0; k < count; k++) { m.makeTranslation(center[0] + gaussian(r) * s, center[1] + gaussian(r) * s, center[2] + gaussian(r) * s); inst.setMatrixAt(k, m); }
    inst.instanceMatrix.needsUpdate = true;
    objs.push({ id: "cluster-" + (i + 1), group: "cluster-" + (i + 1), label: c.label || "Cluster " + (i + 1), object: inst });
  });
  return { floor: false, objects: [...objs, ...axesObjects(4, p.axes || ["PC1", "PC2", "PC3"])], view: "iso", always: false, callouts: true };
};

A["loss-landscape"] = (p) => {
  const expr = p.expr || "0.16*(x^2+y^2)+sin(1.4*x)*cos(1.4*y)*0.9";
  const base = A.surface({ expr, range: p.range === undefined ? 5 : p.range, res: 56, colormap: "heat", label: "Loss surface", axes: ["weight 1", "weight 2", "loss"] });
  const f = makeFn(expr, "0"), start = p.start || [-3.6, 3.2];
  let path, tube, ball, step = 0;
  const make = (lr) => {
    path = gradientDescent((x, y) => f({ x, y }), start, lr, Math.round(clamp(p.steps || 90, 5, 300)));
    const pts = path.map((q) => [q[0], f({ x: q[0], y: q[1] }) + 0.14, q[1]]);
    return pts;
  };
  let pts = make(0.12);
  tube = tubeMesh(pts, 0.06, 0xfde047, true);
  ball = new THREE.Mesh(new THREE.SphereGeometry(0.2, 24, 16), new THREE.MeshBasicNodeMaterial({ color: 0xffffff }));
  ball.position.set(pts[0][0], pts[0][1], pts[0][2]);
  const objs = [...base.objects, { id: "path", group: "path", label: "Descent path", object: tube }, { id: "optimizer", group: "optimizer", label: "Optimizer", object: ball }];
  return { floor: false,
    objects: objs, view: "iso", always: true, callouts: true,
    vars: [{ name: "lr", label: "Learning rate", min: 0.02, max: 0.45, step: 0.01, value: 0.12 }],
    onVars: (scope) => { base.onVars(scope); pts = make(clamp(scope.lr === undefined ? 0.12 : scope.lr, 0.01, 0.6)); const old = tube.geometry; tube.geometry = tubeMesh(pts, 0.06, 0, false).geometry; old.dispose(); step = 0; },
    frame: (t) => { const i = Math.min(pts.length - 1, Math.floor((t * 7) % (pts.length + 12))); const q = pts[Math.max(0, Math.min(i, pts.length - 1))]; ball.position.set(q[0], q[1] + 0.1, q[2]); },
    hud: () => "Steps taken: " + (path.length - 1) + " · final loss " + f({ x: path[path.length - 1][0], y: path[path.length - 1][1] }).toFixed(2),
  };
};

A["neural-net"] = (p) => {
  const layers = (p.layers && p.layers.length > 1 ? p.layers : [3, 5, 4, 2]).slice(0, 6).map((v) => Math.round(clamp(v, 1, 8)));
  const names = ["Input layer", "Hidden layer", "Hidden layer", "Hidden layer", "Hidden layer", "Output layer"];
  const parts = [], pos = [];
  layers.forEach((n, li) => {
    pos.push([]);
    for (let i = 0; i < n; i++) {
      const q = [(li - (layers.length - 1) / 2) * 2.2, ((n - 1) / 2 - i) * 0.95, 0];
      pos[li].push(q);
      parts.push({ id: "n-" + li + "-" + i, group: "layer-" + li, label: i === 0 ? (li === 0 ? names[0] : li === layers.length - 1 ? names[5] : names[1]) : "", type: "sphere", size: [0.26], pos: q, shader: "glow", color: li === 0 ? "#38bdf8" : li === layers.length - 1 ? "#34d399" : "#a78bfa", phase: li * 0.9 + i * 0.4 });
    }
  });
  const lines = [], conn = [];
  for (let li = 0; li < layers.length - 1; li++) pos[li].forEach((a, ai) => pos[li + 1].forEach((b, bi) => { lines.push(a[0], a[1], a[2], b[0], b[1], b[2]); conn.push({ li, a, b }); }));
  const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  const wires = new THREE.LineSegments(lg, new THREE.LineBasicNodeMaterial({ color: 0x8892b0, transparent: true, opacity: 0.4 }));
  const pulses = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 10, 8), new THREE.MeshBasicNodeMaterial({ color: 0xfde047 }), conn.length);
  const m = new THREE.Matrix4(), hide = new THREE.Matrix4().makeScale(0, 0, 0);
  return { floor: false,
    parts, view: "front", always: true, callouts: true,
    objects: [{ id: "weights", group: "weights", label: "Weights", object: wires }, { id: "signals", group: "signals", label: "Signal", object: pulses }],
    frame: (t) => {
      const wave = (t * 0.7) % (layers.length + 0.6);
      conn.forEach((c, i) => {
        const u = wave - c.li;
        if (u <= 0 || u >= 1) { pulses.setMatrixAt(i, hide); return; }
        m.makeTranslation(c.a[0] + (c.b[0] - c.a[0]) * u, c.a[1] + (c.b[1] - c.a[1]) * u, 0); pulses.setMatrixAt(i, m);
      });
      pulses.instanceMatrix.needsUpdate = true;
    },
  };
};

A.projectile = (p) => {
  const ground = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const x = c.getContext("2d"); x.fillStyle = "rgba(120,130,170,0.10)"; x.fillRect(0, 0, 256, 256); x.strokeStyle = "rgba(160,170,210,0.45)"; x.lineWidth = 2;
    for (let i = 0; i <= 8; i++) { x.beginPath(); x.moveTo(i * 32, 0); x.lineTo(i * 32, 256); x.moveTo(0, i * 32); x.lineTo(256, i * 32); x.stroke(); }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(10, 3);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(20, 6), new THREE.MeshBasicNodeMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2; mesh.position.set(8, -0.01, 0); return mesh;
  })();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 16), stdMat(colorOf("orange"), { emissive: new THREE.Color(0xff8a3d), emissiveIntensity: 0.6 }));
  let tr, traj, vArrow, vx, vy, apex, rangeMark;
  const arrowObj = { id: "velocity", group: "velocity", label: "Launch velocity", object: new THREE.Mesh(new THREE.BufferGeometry(), stdMat(0xfde047)) };
  const compute = (s) => {
    traj = projectile(s.angle === undefined ? p.angle || 45 : s.angle, s.speed === undefined ? p.speed || 9 : s.speed, s.gravity === undefined ? p.gravity || 9.81 : s.gravity, 72);
    return traj.pts.map((q) => [q[0], q[1], 0]);
  };
  let pts = compute({});
  tr = tubeMesh(pts, 0.05, 0x7dd3fc, true);
  const rebuildArrow = () => { const o = arrowObj.object; o.geometry.dispose(); o.geometry = arrowGeometry(Math.max(0.4, Math.hypot(traj.vx, traj.vy) * 0.28), 0.05); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(traj.vx, traj.vy, 0).normalize()); };
  rebuildArrow();
  apex = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshBasicNodeMaterial({ color: 0xf472b6 }));
  rangeMark = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 28), new THREE.MeshBasicNodeMaterial({ color: 0x34d399 }));
  const place = () => { const k = traj.pts.reduce((b, q, i) => (q[1] > traj.pts[b][1] ? i : b), 0); apex.position.set(traj.pts[k][0], traj.pts[k][1], 0); rangeMark.position.set(traj.range, 0, 0); };
  place();
  return {
    objects: [{ id: "ground", group: "ground", object: ground }, { id: "trajectory", group: "trajectory", label: "Trajectory", object: tr }, arrowObj, { id: "ball", group: "ball", label: "Projectile", object: ball }, { id: "apex", group: "apex", label: "Apex", object: apex }, { id: "range", group: "range", label: "Range", object: rangeMark }],
    view: "front", always: true, callouts: true,
    vars: [{ name: "angle", label: "Launch angle", min: 5, max: 85, step: 1, value: p.angle || 45 }, { name: "speed", label: "Speed", min: 2, max: 16, step: 0.5, value: p.speed || 9 }, { name: "gravity", label: "Gravity", min: 1, max: 24, step: 0.1, value: p.gravity || 9.81 }],
    onVars: (scope) => { pts = compute(scope); const old = tr.geometry; tr.geometry = tubeMesh(pts, 0.05, 0, false).geometry; old.dispose(); rebuildArrow(); place(); },
    frame: (t) => { const u = ((t * 0.32) % 1.25); const i = Math.min(pts.length - 1, Math.floor(Math.min(1, u) * (pts.length - 1))); ball.position.set(pts[i][0], pts[i][1] + 0.1, 0); },
    hud: () => "Range " + traj.range.toFixed(1) + " m · apex " + traj.apex.toFixed(1) + " m · flight " + traj.flight.toFixed(2) + " s",
  };
};

A.pendulum = (p) => {
  const bob = new THREE.Mesh(new THREE.SphereGeometry(0.3, 40, 28), physical(PRESETS.gold, new THREE.Color(PRESETS.gold.c)));
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1, 14), physical(PRESETS.steel, new THREE.Color(PRESETS.steel.c)));
  const pivot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 28), physical(PRESETS.dark, new THREE.Color(0x56607a)));
  pivot.rotation.x = Math.PI / 2;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.16, 0.5), physical(PRESETS.dark, new THREE.Color(0x3a4152)));
  beam.position.set(0, 0.17, 0);
  const arc = tubeMesh(Array.from({ length: 41 }, (_, i) => { const a = -1.2 + (2.4 * i) / 40; return [Math.sin(a) * 1.0, -Math.cos(a) * 1.0, -0.02]; }), 0.012, 0x64748b, false); // reference arc
  const TRAIL = 56, trail = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicNodeMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.55 }), TRAIL);
  const hide = new THREE.Matrix4().makeScale(0, 0, 0), m = new THREE.Matrix4();
  let th = 0.9, om = 0, L = clamp(p.length || 2, 0.6, 4), g = p.gravity || 9.81, damp = p.damping === undefined ? 0.04 : p.damping, hist = [], E0 = 1;
  const energy = () => 0.5 * L * L * om * om + g * L * (1 - Math.cos(th));
  const apply = (record) => {
    const x = Math.sin(th) * L, y = -Math.cos(th) * L;
    bob.position.set(x, y, 0);
    // The rod runs from the pivot (0,0) to the bob: its midpoint, its length, and its tilt (rotating +y about z by th gives the line (-sin th, cos th), parallel to (sin th, -cos th)).
    rod.position.set(x / 2, y / 2, 0); rod.scale.set(1, L, 1); rod.rotation.set(0, 0, th);
    if (record) { hist.unshift([x, y]); if (hist.length > TRAIL) hist.pop(); }
    for (let i = 0; i < TRAIL; i++) { const q = hist[i]; if (!q) { trail.setMatrixAt(i, hide); continue; } const k = 1 - i / TRAIL; m.makeScale(k, k, k).setPosition(q[0], q[1], 0); trail.setMatrixAt(i, m); }
    trail.instanceMatrix.needsUpdate = true;
  };
  const reset = () => { th = 0.9; om = 0; hist = []; E0 = energy() || 1; apply(false); };
  reset();
  return {
    objects: [{ id: "beam", group: "support", label: "Support", object: beam }, { id: "pivot", group: "pivot", label: "Pivot", object: pivot }, { id: "rod", group: "rod", label: "Rod (length L)", object: rod }, { id: "bob", group: "bob", label: "Bob (mass)", object: bob }, { id: "arc", group: "arc", object: arc }, { id: "trail", group: "trail", object: trail }],
    // The swing reaches about L either side and L below the pivot: tell the camera, so the frame is right at every length.
    bounds: [[-L * 1.3, -L * 1.35, -0.4], [L * 1.3, 0.5, 0.4]],
    view: "front", always: true, callouts: true,
    vars: [{ name: "length", label: "Length L (m)", min: 0.6, max: 4, step: 0.1, value: L }, { name: "gravity", label: "Gravity g (m/s²)", min: 1, max: 24, step: 0.1, value: g }, { name: "damping", label: "Damping", min: 0, max: 0.8, step: 0.01, value: damp }],
    onVars: (s) => { L = s.length === undefined ? L : s.length; g = s.gravity === undefined ? g : s.gravity; damp = s.damping === undefined ? damp : s.damping; reset(); },
    frame: (t, dt) => { const sub = Math.max(1, Math.ceil(dt / 0.004)); for (let i = 0; i < sub; i++) [th, om] = pendulumStep(th, om, L, g, damp, dt / sub); apply(true); },
    hud: () => "Period T = 2π√(L/g) = " + (2 * Math.PI * Math.sqrt(L / g)).toFixed(2) + " s · angle " + ((th * 180) / Math.PI).toFixed(0) + "° · energy " + Math.round((energy() / E0) * 100) + "%",
  };
};

// Two cars, a head-on collision: momentum is conserved, kinetic energy is not (the coefficient of restitution e decides how much survives).
// The cars crumple in proportion to the energy lost, sparks fly, and the HUD shows momentum and energy before and after.
function carObject(hex) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new RoundedBoxGeometry(2.0, 0.5, 1.0, 4, 0.14), physical(PRESETS.plastic, new THREE.Color(hex)));
  body.position.y = 0.45;
  const cabin = new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.42, 0.88, 4, 0.14), physical(PRESETS.plastic, new THREE.Color(hex)));
  cabin.position.set(-0.1, 0.89, 0);
  const glass = new THREE.Mesh(new RoundedBoxGeometry(1.04, 0.3, 0.9, 3, 0.1), physical(PRESETS.glass, new THREE.Color(PRESETS.glass.c)));
  glass.position.set(-0.1, 0.9, 0);
  g.add(body, cabin, glass);
  const wheelG = new THREE.CylinderGeometry(0.26, 0.26, 0.22, 20), wheelM = physical(PRESETS.rubber, new THREE.Color(PRESETS.rubber.c));
  [[0.62, 0.52], [0.62, -0.52], [-0.62, 0.52], [-0.62, -0.52]].forEach(([x, z]) => { const w = new THREE.Mesh(wheelG, wheelM); w.rotation.x = Math.PI / 2; w.position.set(x, 0.26, z); g.add(w); });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.3), physical(PRESETS.emissive, new THREE.Color(0xfff2b0)));
  lamp.position.set(1.0, 0.5, 0.3); const lamp2 = lamp.clone(); lamp2.position.z = -0.3; g.add(lamp, lamp2);
  return g;
}
A.collision = (p) => {
  const car1 = carObject(0xd97757), car2 = carObject(0x6a9bcc);
  car2.rotation.y = Math.PI; // faces left
  const road = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.05, 2.4), physical(PRESETS.dark, new THREE.Color(0x2c3038)));
  road.position.y = -0.02;
  const mark = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.06, 0.06), physical(PRESETS["plastic-matte"], new THREE.Color(0xf5d76e)));
  mark.position.y = 0.0;
  const SPARKS = 28, sparks = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 6, 5), new THREE.MeshBasicNodeMaterial({ color: 0xffd25a }), SPARKS);
  const S = { m1: clamp(p.m1 || 1200, 200, 5000), m2: clamp(p.m2 || 1800, 200, 5000), v1: clamp(p.v1 || 14, 1, 40), v2: p.v2 === undefined ? -8 : clamp(p.v2, -40, 40), e: p.restitution === undefined ? 0.25 : clamp(p.restitution, 0, 1) };
  let x1, x2, v1, v2, hit, tHit, tSim, sp, p0, ke0, p1, ke1;
  const HALF = 1.0, hide = new THREE.Matrix4().makeScale(0, 0, 0), mtx = new THREE.Matrix4();
  const reset = () => {
    x1 = -4; x2 = 4; v1 = S.v1; v2 = S.v2; hit = false; tHit = 0; tSim = 0; sp = [];
    p0 = S.m1 * S.v1 + S.m2 * S.v2; ke0 = 0.5 * S.m1 * S.v1 * S.v1 + 0.5 * S.m2 * S.v2 * S.v2; p1 = p0; ke1 = ke0;
    car1.scale.set(1, 1, 1); car2.scale.set(1, 1, 1);
    for (let i = 0; i < SPARKS; i++) sparks.setMatrixAt(i, hide); sparks.instanceMatrix.needsUpdate = true;
    place();
  };
  const place = () => { car1.position.x = x1; car2.position.x = x2; };
  reset();
  return {
    objects: [{ id: "road", group: "road", label: "Road", object: road }, { id: "line", group: "road", object: mark }, { id: "car1", group: "car-a", label: "Car A", object: car1 }, { id: "car2", group: "car-b", label: "Car B", object: car2 }, { id: "sparks", group: "impact", label: "Impact", object: sparks }],
    bounds: [[-5.75, -0.2, -1.2], [5.75, 1.6, 1.2]],
    view: "iso", always: true, floor: false, callouts: true,
    vars: [
      { name: "m1", label: "Mass A (kg)", min: 200, max: 5000, step: 50, value: S.m1 }, { name: "m2", label: "Mass B (kg)", min: 200, max: 5000, step: 50, value: S.m2 },
      { name: "v1", label: "Speed A (m/s)", min: 1, max: 40, step: 1, value: S.v1 }, { name: "v2", label: "Velocity B (m/s)", min: -40, max: 40, step: 1, value: S.v2 },
      { name: "restitution", label: "Bounciness e (0 = sticks, 1 = elastic)", min: 0, max: 1, step: 0.05, value: S.e },
    ],
    onVars: (s) => { S.m1 = s.m1 ?? S.m1; S.m2 = s.m2 ?? S.m2; S.v1 = s.v1 ?? S.v1; S.v2 = s.v2 ?? S.v2; S.e = s.restitution ?? S.e; reset(); },
    frame: (t, dt) => {
      tSim += dt;
      const sub = Math.max(1, Math.ceil(dt / 0.004)), h = dt / sub;
      for (let i = 0; i < sub; i++) {
        x1 += v1 * h; x2 += v2 * h;
        const crumple = 1 - 0.18 * Math.min(1, hit ? (ke0 - ke1) / Math.max(ke0, 1) : 0);
        if (!hit && x1 + HALF * 1 >= x2 - HALF * 1) {
          hit = true; tHit = tSim; const M = S.m1 + S.m2;
          const a = ((S.m1 - S.e * S.m2) * v1 + (1 + S.e) * S.m2 * v2) / M, b = ((S.m2 - S.e * S.m1) * v2 + (1 + S.e) * S.m1 * v1) / M;
          v1 = a; v2 = b; p1 = S.m1 * v1 + S.m2 * v2; ke1 = 0.5 * S.m1 * v1 * v1 + 0.5 * S.m2 * v2 * v2;
          const mx = (x1 + x2) / 2; for (let k = 0; k < SPARKS; k++) sp.push([mx, 0.6 + Math.random() * 0.4, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 7, 1 + Math.random() * 4, (Math.random() - 0.5) * 3, 1]);
          car1.scale.x = crumple; car2.scale.x = crumple;
        }
        if (hit) { const fr = 5.5 * h; v1 -= Math.sign(v1) * Math.min(Math.abs(v1), fr); v2 -= Math.sign(v2) * Math.min(Math.abs(v2), fr); }
      }
      if (hit) { const c = 1 - 0.18 * Math.min(1, (ke0 - ke1) / Math.max(ke0, 1)); car1.scale.x += (c - car1.scale.x) * 0.3; car2.scale.x += (c - car2.scale.x) * 0.3; }
      // the cars never pass through each other: a left/right wall at the contact patch while overlapping
      if (x1 + HALF > x2 - HALF) { const mid = (x1 + x2) / 2; x1 = mid - HALF; x2 = mid + HALF; }
      place();
      for (let i = 0; i < SPARKS; i++) {
        const s = sp[i]; if (!s || s[6] <= 0) { sparks.setMatrixAt(i, hide); continue; }
        s[0] += s[3] * dt; s[1] += s[4] * dt; s[2] += s[5] * dt; s[4] -= 12 * dt; s[6] -= dt * 1.4;
        if (s[1] < 0.05) { s[1] = 0.05; s[4] *= -0.3; }
        const k = Math.max(0.01, s[6]); mtx.makeScale(k, k, k).setPosition(s[0], s[1], s[2]); sparks.setMatrixAt(i, mtx);
      }
      sparks.instanceMatrix.needsUpdate = true;
      if (tSim - (hit ? tHit : 0) > (hit ? 4.5 : 12)) reset();
    },
    hud: () => hit
      ? "Momentum " + Math.round(p0) + " → " + Math.round(p1) + " kg·m/s (conserved) · kinetic energy " + Math.round(ke0 / 1000) + " → " + Math.round(ke1 / 1000) + " kJ (" + Math.round((1 - ke1 / Math.max(ke0, 1)) * 100) + "% lost as heat, sound and deformation)"
      : "Before impact: momentum " + Math.round(p0) + " kg·m/s · kinetic energy " + Math.round(ke0 / 1000) + " kJ",
  };
};

// ------------------------------------------------------------------ scene runtime
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
/**
 * Frames along a path: points sampled evenly by length, unit tangents, and an up vector carried round the curve without twisting
 * (parallel transport from `upHint`, default world up). A band built on these frames, or a part riding them, never flips at a bend:
 * on a half-pipe that curls over, up keeps pointing at the inside of the curve.
 */
function pathFrames(points, upHint, samples = 160) {
  const pts = points.slice(0, 96).map((q) => new THREE.Vector3(clamp(q[0], -200, 200), clamp(q[1], -200, 200), clamp(q[2] || 0, -200, 200)));
  const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  const P = [], T = [], U = [];
  for (let i = 0; i <= samples; i++) { const u = i / samples; P.push(curve.getPointAt(u)); T.push(curve.getTangentAt(u).normalize()); }
  const up = new THREE.Vector3(...(Array.isArray(upHint) ? upHint : [0, 1, 0])).normalize();
  up.addScaledVector(T[0], -up.dot(T[0]));
  if (up.lengthSq() < 1e-8) { up.set(Math.abs(T[0].z)>.9?1:0,0,Math.abs(T[0].z)>.9?0:1); up.addScaledVector(T[0], -up.dot(T[0])); }
  U.push(up.normalize());
  const q = new THREE.Quaternion();
  for (let i = 1; i <= samples; i++) {
    q.setFromUnitVectors(T[i - 1], T[i]);
    const u = U[i - 1].clone().applyQuaternion(q);
    u.addScaledVector(T[i], -u.dot(T[i]));
    U.push(u.lengthSq() > 1e-10 ? u.normalize() : U[i - 1].clone());
  }
  return { P, T, U, samples, length: curve.getLength() };
}

const VIEWS = { iso: [1, 0.72, 1.25], front: [0, 0.15, 1], side: [1, 0.15, 0], left: [-1, 0.15, 0], top: [0, 1, 0.001], back: [0, 0.15, -1], below: [0.3, -1, 0.4] };

const spinQ = new THREE.Quaternion(), spinV = new THREE.Vector3();
function applyAnim(node, t, travelX = 0) {
  const a = node.userData.anim;
  if (!a) return;
  const mesh = node.userData.mesh;
  switch (a.type) {
    case "spin": {
      const target = node.userData.pivot || mesh;
      if (!target.userData.restQ) target.userData.restQ = target.quaternion.clone();
      const angle = (a.rollRadius > 0 ? -travelX / a.rollRadius : (a.speed === undefined ? 0.6 : a.speed) * t) + (a.phase || 0);
      const axis = a.axisVec || (a.axis === "x" ? [1, 0, 0] : a.axis === "z" ? [0, 0, 1] : [0, 1, 0]);
      node.userData.motorAngle = angle / DEG;
      spinQ.setFromAxisAngle(spinV.fromArray(axis).normalize(), angle);
      target.quaternion.copy(target.userData.restQ).premultiply(spinQ);
      break;
    }
    case "swing": {
      // A hinge: oscillate amp degrees either side of the rest pose, about axisVec through the pivot (a door, a pedal arm, a pendulum).
      const target = node.userData.pivot || mesh;
      if (!target.userData.restQ) target.userData.restQ = target.quaternion.clone();
      // bias centres the swing: a door rigged with range [0, 80] swings between closed and open (bias 40, amp 40)
      const ang = ((a.bias || 0) + (a.amp === undefined ? 30 : a.amp) * Math.sin(t * (a.speed === undefined ? 1.5 : a.speed) + (a.phase || 0))) * DEG;
      const v = a.axisVec || [0, 0, 1];
      node.userData.motorAngle = ang / DEG;
      spinQ.setFromAxisAngle(spinV.fromArray(v).normalize(), ang);
      target.quaternion.copy(target.userData.restQ).premultiply(spinQ);
      break;
    }
    case "slide": {
      // back and forth along a line (a piston, a drawer, a valve): bias + amp * sin, along axisVec from the rest position
      const v = a.axisVec || [0, 1, 0], d = (a.bias || 0) + (a.amp === undefined ? 0.2 : a.amp) * Math.sin(t * (a.speed === undefined ? 2 : a.speed) + (a.phase || 0));
      mesh.position.set(node.userData.base.x + v[0] * d, node.userData.base.y + v[1] * d, node.userData.base.z + v[2] * d);
      break;
    }
    case "orbit": {
      const ang = t * (a.speed === undefined ? 0.5 : a.speed) + (a.phase || 0);
      if (Array.isArray(a.center) && Array.isArray(a.axisVec)) {
        // about any axis through any centre (a moon round its planet): the frame must match rig.ts orbitFrame
        const ax = new THREE.Vector3().fromArray(a.axisVec).normalize();
        const u = new THREE.Vector3().crossVectors(Math.abs(ax.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), ax).normalize();
        const w = new THREE.Vector3().crossVectors(ax, u), r = a.radius || 0;
        const centre = new THREE.Vector3().fromArray(a.center);
        if (node.userData.pivot) centre.sub(node.userData.pivot.position);
        mesh.position.copy(centre).addScaledVector(u, Math.cos(ang) * r).addScaledVector(w, Math.sin(ang) * r);
        break;
      }
      if (a.plane === "xy") {
        const v = new THREE.Vector3(Math.cos(ang) * a.radius, Math.sin(ang) * a.radius, 0);
        if (a.rot) v.applyEuler(new THREE.Euler(a.rot[0] * DEG, a.rot[1] * DEG, a.rot[2] * DEG));
        mesh.position.copy(v);
      } else mesh.position.set(Math.cos(ang) * a.radius, a.y || 0, Math.sin(ang) * a.radius);
      break;
    }
    case "bob": mesh.position.y = node.userData.base.y + Math.sin(t * (a.speed ?? 1.5)) * (a.amp === undefined ? 0.1 : a.amp); break;
    case "pulse": { const k = 1 + Math.sin(t * (a.speed ?? 6)) * (a.amp === undefined ? 0.1 : a.amp); mesh.scale.set(node.userData.baseScale.x * k, node.userData.baseScale.y * (0.94 + k * 0.06), node.userData.baseScale.z * k); break; }
    case "beat": {
      // A heartbeat, not a sine: a quick squeeze (systole), a slower release, then rest until the next beat. speed = beats per second.
      const u = (((t * (a.speed ?? 1.2) + (a.phase || 0)) % 1) + 1) % 1, amp = a.amp === undefined ? 0.06 : a.amp;
      const c = u < 0.12 ? Math.sin((u / 0.12) * Math.PI / 2) : u < 0.46 ? 0.5 + 0.5 * Math.cos(((u - 0.12) / 0.34) * Math.PI) : 0;
      const bs = node.userData.baseScale, k = 1 - c * amp;
      mesh.scale.set(bs.x * k, bs.y * (1 - c * amp * 0.7), bs.z * k);
      break;
    }
    case "travel": {
      if (mesh.userData.stream) {
        // every particle of a stream moves along the one path, evenly spaced and at constant speed
        const st = mesh.userData.stream, base = t * (a.speed ?? 0.4) + (a.phase || 0);
        for (let i = 0; i < st.count; i++) { st.curve.getPointAt((((base + i / st.count) % 1) + 1) % 1, st.v); mesh.setMatrixAt(i, st.m4.makeTranslation(st.v.x, st.v.y, st.v.z)); }
        mesh.instanceMatrix.needsUpdate = true;
        break;
      }
      const u = ((t * (a.speed ?? 0.4) + (a.phase || 0)) % 1 + 1) % 1;
      if (Array.isArray(a.path) && a.path.length > 1) {
        // along a smooth curve through the points, at constant speed (arc-length parameter)
        let curve = node.userData.travelCurve;
        if (!curve) curve = node.userData.travelCurve = new THREE.CatmullRomCurve3(a.path.map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, "centripetal");
        curve.getPointAt(u, mesh.position);
        break;
      }
      if (!a.from || !a.to) break;
      mesh.position.set(a.from[0] + (a.to[0] - a.from[0]) * u, a.from[1] + (a.to[1] - a.from[1]) * u, a.from[2] + (a.to[2] - a.from[2]) * u);
      break;
    }
  }
}

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }

/** Pick the backend deliberately. WebGPU is great on desktop Chromium, but on phones and WebKit negotiating an adapter can stall for seconds (or fail),
 *  and these scenes gain nothing from it. So: WebGL2 on mobile/WebKit; WebGPU elsewhere with a short deadline; on any failure retry on WebGL2. */
async function createRenderer(spec) {
  const ua = navigator.userAgent || "";
  const mobileOrWebKit = /iPhone|iPad|iPod|Android|Mobile/i.test(ua) || (/Safari/i.test(ua) && !/Chrome|Chromium|Edg/i.test(ua)) || (navigator.maxTouchPoints > 1 && /Macintosh/i.test(ua));
  // WebGL2 unless a spec explicitly asks for WebGPU: these scenes gain nothing from it, and the shared canvas path is the verified one everywhere.
  const want = spec.renderer === "webgpu" ? "webgpu" : "webgl";
  const make = (forceWebGL) => {
    const r = new THREE.WebGPURenderer({ antialias: true, alpha: true, forceWebGL });
    r.setClearColor(0x000000, 0);
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobileOrWebKit ? 1.75 : 2));
    // Khronos PBR Neutral: authored base colours come out as written (ACES shifts hues and darkens mid-tones), highlights still roll off.
    r.toneMapping = THREE.NeutralToneMapping;
    // Real shadow maps from the key light: parts shade each other and the model sits on its ground.
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    return r;
  };
  let renderer = make(want === "webgl");
  try {
    await Promise.race([renderer.init(), new Promise((_, rej) => setTimeout(() => rej(new Error("renderer init timed out")), want === "webgpu" ? 12000 : 5000))]);
  } catch (e) {
    try { renderer.dispose(); } catch (_) { /* already gone */ }
    renderer = make(true);
    await renderer.init();
  }
  return { renderer, mobileOrWebKit };
}

// One light rig for every viewer (static, live build, edit overlay): a sky/ground fill, a key light (the shadow caster) and a cool rim.
function addStageLights(scene, look) {
  const hemi = new THREE.HemisphereLight(0xffffff, 0x3a4468, look === "toon" ? 1.05 : 1.6);
  const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(4, 7, 5);
  const rim = new THREE.DirectionalLight(0x8aa8ff, 1.1); rim.position.set(-5, 3, -4);
  scene.add(hemi, key, rim);
  return { hemi, key, rim };
}

async function mountStatic(host) {
  let spec;
  try { spec = JSON.parse(host.getAttribute("data-spec") || "{}"); } catch (e) { return fail(host, "Invalid 3D spec", []); }
  const labelsList = [];
  try {
    const builder = spec.asset && NX3D.assets[spec.asset];
    const built = builder ? builder(spec.params || spec) : { parts: [], view: spec.view || "iso" };
    const always = !!(built.always || spec.always || spec.parts?.some(p => p.anim && !p.anim.inherited && p.role !== "ground") || (spec.timeline && Array.isArray(spec.timeline.tracks) && spec.timeline.tracks.length));
    const partsSpec = (built.parts || []).concat(Array.isArray(spec.parts) ? spec.parts : []);
    if (!partsSpec.length && !(built.objects && built.objects.length)) return fail(host, "Nothing to show", []);
    if (partsSpec.some((q) => q && q.shader && NX3D.shaders[q.shader])) await ensureTSL();
    await loadProcs(partsSpec);

    host.textContent = "";
    host.style.setProperty("--nx3d-h", clamp(spec.height || 380, 220, 560) + "px");
    const stage = el("div", "nx3d-stage"), bar = el("div", "nx3d-bar");
    host.appendChild(stage); host.appendChild(bar);
    const loading = el("div", "nx3d-loading"); loading.setAttribute("role", "status"); loading.appendChild(el("span", "nx3d-spin")); loading.appendChild(el("span", "", "Preparing 3D…")); stage.appendChild(loading);
    const slow = setTimeout(() => { const t = loading.lastChild; if (t) t.textContent = "Still loading the 3D engine (slow connection)…"; }, 9000);
    host.addEventListener("nx3d-ready", () => clearTimeout(slow), { once: true });

    quality = QUALITY[spec.quality] || 1;
    const { renderer, mobileOrWebKit } = await createRenderer(spec);
    const canvas = renderer.domElement;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", (spec.title || "3D model") + ". Drag to rotate.");
    stage.appendChild(canvas);

    const scene = new THREE.Scene();
    // A soft studio environment gives metals and clearcoats something to reflect. It loads AFTER the first frame, so the model is on screen first.
    const { hemi, key } = addStageLights(scene, spec.look);
    const attachEnvironment = async () => {
      try {
        const { RoomEnvironment } = await import("three/addons/environments/RoomEnvironment.js");
        const pmrem = new THREE.PMREMGenerator(renderer);
        scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environmentIntensity = 0.9;
        hemi.intensity = 0.8;
        wake();
      } catch (e) { /* no environment: the direct lights still light everything */ }
    };

    const root = new THREE.Group();
    scene.add(root);
    const nodes = Object.create(null), order = [];
    if (partsSpec.length > MAX_PARTS) throw new RangeError("Scene part budget exceeded");
    partsSpec.forEach((ps, i) => { const node = buildPart(ps, i, spec.materials); root.add(node); nodes[node.userData.id] = node; order.push(node); if (ps.label) labelsList.push(ps.label); });
    // Live objects made by an asset (surfaces, instanced clouds, tubes): wrapped like parts so labels, highlight and explode treat them the same.
    (built.objects || []).forEach((o) => {
      const node = new THREE.Group(); node.add(o.object);
      node.userData = { id: o.id, group: o.group || o.id, label: o.label || "", anim: null, mesh: o.object, pivot: null, base: o.object.position.clone(), baseScale: o.object.scale.clone() };
      o.object.userData.node = node; root.add(node); nodes[o.id] = node; order.push(node);
      if (o.label) labelsList.push(o.label);
    });
    // Live links (muscles, connecting rods, ropes between moving parts): every frame each linked part is placed between its two anchor
    // points as they are NOW (centre, direction, length); with "bulge" it keeps its volume, thickening as it shortens.
    const links = partsSpec.filter((ps) => ps && ps.link && ps.link.a && ps.link.b && nodes[ps.id]).map((ps) => ({ node: nodes[ps.id], a: ps.link.a, b: ps.link.b, bulge: !!ps.link.bulge, ax: /^(torus|ring|plane|extrude|gear)$/.test(ps.type) ? 2 : ps.type === "loft" ? 0 : 1, rest: 0 }));
    const LA = new THREE.Vector3(), LB = new THREE.Vector3(), LD = new THREE.Vector3(), LQ = new THREE.Quaternion(), LM = new THREE.Matrix4(), LS = new THREE.Vector3(), AXES3 = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
    function solveLinks() {
      for (const L of links) {
        const na = nodes[L.a.id], nb = nodes[L.b.id], m = L.node.userData.mesh;
        const ma = na && na.userData.mesh, mb = nb && nb.userData.mesh;
        if (!ma || !mb || !m || !m.parent) continue;
        ma.updateWorldMatrix(true, false); mb.updateWorldMatrix(true, false); m.parent.updateWorldMatrix(true, false);
        LA.set(L.a.local[0], L.a.local[1], L.a.local[2]).applyMatrix4(ma.matrixWorld);
        LB.set(L.b.local[0], L.b.local[1], L.b.local[2]).applyMatrix4(mb.matrixWorld);
        LD.subVectors(LB, LA);
        const len = LD.length();
        if (len < 1e-6) continue;
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        const bb = m.geometry.boundingBox, gl = Math.max(1e-6, L.ax === 0 ? bb.max.x - bb.min.x : L.ax === 1 ? bb.max.y - bb.min.y : bb.max.z - bb.min.z);
        const f = len / gl;
        if (!L.rest) L.rest = f;
        const side = L.bulge ? Math.sqrt(Math.max(0.25, Math.min(4, L.rest / f))) : 1;
        LQ.setFromUnitVectors(AXES3[L.ax], LD.multiplyScalar(1 / len));
        LS.set(side, side, side); LS.setComponent(L.ax, f);
        LM.compose(LA.add(LB).multiplyScalar(0.5), LQ, LS);
        LM.premultiply(new THREE.Matrix4().copy(m.parent.matrixWorld).invert());
        LM.decompose(m.position, m.quaternion, m.scale);
      }
    }
    const rootAnim = spec.rootAnim || built.root || null;
    root.userData = { anim: rootAnim && rootAnim.type ? rootAnim : null };

    root.updateMatrixWorld(true);
    // Precise (per-vertex) bounds: a rotated part's loose box is the box of its rotated local box, which adds empty space and frames the model off-centre.
    // The camera frames the subject: a part the author declared the ground (role "ground") is the stage it stands on, so a wide floor
    // does not shrink the model to a speck. A scene that is only ground is framed whole.
    const subject = order.filter((n) => !n.userData.fixed), framed = subject.length && subject.length < order.length ? subject : [root], box = new THREE.Box3();
    framed.forEach((n) => box.expandByObject(n, true));
    if (built.bounds) { box.expandByPoint(new THREE.Vector3(...built.bounds[0])); box.expandByPoint(new THREE.Vector3(...built.bounds[1])); }
    const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const radius = Math.max(0.5, size.length() / 2);
    root.position.sub(center);
    root.updateMatrixWorld(true);
    const rootBase = root.position.clone(), rootScale = root.scale.clone();
    const toon = spec.look === "toon";
    finishSurfaces(root, radius, toon);


    // See-through enclosures are declared, never inferred: a part with role "enclosure" or "seeThrough": true is drawn as light glass at rest,
    // so what it encloses can be seen, labelled and explained. Its outline is dropped so the inside reads clearly.
    for (const n of order) {
      const ps = (spec.parts || []).find((p) => p && p.id === n.userData.id);
      const mesh = n.userData.mesh;
      if (!ps || !mesh || !mesh.material || mesh.material.transparent || ps.seeThrough === false || !(ps.role === "enclosure" || ps.seeThrough === true)) continue;
      const m = mesh.material.clone();
      m.transparent = true; m.opacity = 0.26; m.depthWrite = false;
      m.userData = { ...(m.userData || {}), baseOpacity: 0.26, baseTransparent: true, baseDepthWrite: false };
      mesh.material = m; mesh.renderOrder = 2;
      if (mesh.userData.outline) mesh.userData.outline.visible = false;
      n.userData.seeThrough = true;
    }

    // groups + explode vectors (hierarchical decomposition: parts move as groups)
    const groups = Object.create(null);
    order.forEach((n) => { (groups[n.userData.group] = groups[n.userData.group] || []).push(n); });
    // Index ownership once. Semantic parts keep separate mesh, material and transform identities.
    const entities = new Map();
    for (const n of order) {
      if (!n.userData.entity) continue;
      let path = "";
      for (const name of n.userData.entity.split("/")) {
        path = path ? path + "/" + name : name;
        if (!entities.has(path)) entities.set(path, []);
        entities.get(path).push(n);
      }
    }
    const members = id => entities.get(id) || groups[id] || (nodes[id] ? [nodes[id]] : []);
    const gKeys = Object.keys(groups);
    gKeys.forEach((g) => {
      const b = new THREE.Box3();
      groups[g].forEach((n) => b.expandByObject(n));
      const c = b.getCenter(new THREE.Vector3());
      const dir = c.clone().normalize();
      if (dir.lengthSq() < 1e-4) dir.set(0, 1, 0);
      groups[g].forEach((n) => { n.userData.explodeDir = dir.clone(); });
    });
    // Explode opens the model LAYER BY LAYER, spherically. A root part flies out along the ray from the model's centre; each child then fans out
    // from ITS parent (further out along parent-to-child), so a hierarchy unfolds as shells: model, layer, child layer. Copies spread evenly
    // around the centre (six blades) each fly out radially; an off-centre group moves as one.
    const center0 = new THREE.Vector3(), nodeBox = new THREE.Box3();
    const centerOf = (n) => nodeBox.setFromObject(n.userData.mesh).getCenter(new THREE.Vector3());
    const cache = new Map();
    const cohesive = {};
    gKeys.forEach((g) => { const b = new THREE.Box3(); groups[g].forEach((n) => b.expandByObject(n)); cohesive[g] = b.getCenter(new THREE.Vector3()).distanceTo(center0) > radius * 0.22; });
    const unit = (v, fb) => (v.lengthSq() < 1e-8 ? fb.clone() : v.clone().normalize());
    const explodeVecOf = (n) => {
      if (cache.has(n)) return cache.get(n);
      cache.set(n, new THREE.Vector3()); // placeholder: a malformed cycle terminates as a root
      const c = centerOf(n), parent = n.userData.parent && nodes[n.userData.parent];
      let v;
      if (parent && parent !== n) {
        const pv = explodeVecOf(parent), up = new THREE.Vector3(0, 1, 0);
        const out = unit(c.clone().sub(centerOf(parent)), unit(c.clone().sub(center0), up));
        v = pv.clone().add(out.multiplyScalar(radius * 0.42 * Math.pow(0.85, Math.max(0, n.userData.level - 1))));
      } else {
        const g = n.userData.group, from = cohesive[g] ? (() => { const b = new THREE.Box3(); groups[g].forEach((m) => b.expandByObject(m)); return b.getCenter(new THREE.Vector3()); })() : c;
        const off = from.distanceTo(center0);
        // a root sitting at the centre stays put (the layers around it move); otherwise it flies out along the ray from the centre
        v = off < radius * 0.06 ? new THREE.Vector3() : unit(from.clone().sub(center0), new THREE.Vector3(0, 1, 0)).multiplyScalar(radius * 0.7);
      }
      cache.set(n, v);
      return v;
    };
    order.forEach((n) => { n.userData.explodeVec = n.userData.fixed ? new THREE.Vector3() : explodeVecOf(n); });

    const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 500);
    // Orthographic mode: the orbit controls keep driving the perspective camera; a mirrored orthographic camera renders with the SAME framing
    // (its frustum is sized from the orbit distance), so zoom, fly-to, narration and labels all keep working in both modes.
    let ortho = spec.camera === "orthographic";
    const ocam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.05, 500);
    const viewCam = () => {
      if (!ortho) return camera;
      const hh = camera.position.distanceTo(controls.target) * Math.tan((camera.fov * DEG) / 2);
      ocam.left = -hh * camera.aspect; ocam.right = hh * camera.aspect; ocam.top = hh; ocam.bottom = -hh;
      ocam.position.copy(camera.position); ocam.quaternion.copy(camera.quaternion);
      ocam.near = -radius * 20; ocam.far = radius * 40;
      const vw = camera.view;
      if (vw && vw.enabled) ocam.setViewOffset(vw.fullWidth, vw.fullHeight, vw.offsetX, vw.offsetY, vw.width, vw.height); else ocam.clearViewOffset();
      ocam.updateProjectionMatrix(); ocam.updateMatrixWorld();
      return ocam;
    };
    const dirOf = (v) => new THREE.Vector3(...(VIEWS[v] || VIEWS[built.view] || VIEWS.iso)).normalize();
    // Fit to the model's real outline: every point of a bounded vertex sample (instanced copies included) lands inside the frustum from the
    // viewing direction, whatever the aspect ratio. Box corners stand in only for objects without vertices (they enclose the model, so the
    // fit stays safe); the corners of a box around a round or slender model would add empty space and shrink it in frame.
    const corners = [];
    {
      let total = 0;
      const each = (fn) => framed.forEach((n) => n.traverse(fn));
      each((o) => { if (o.isMesh && !o.userData.isOutline && o.geometry && o.geometry.attributes.position) total += o.geometry.attributes.position.count * (o.isInstancedMesh ? o.count : 1); });
      const stride = Math.max(1, Math.ceil(total / 6000)), v = new THREE.Vector3(), im = new THREE.Matrix4(), wm = new THREE.Matrix4();
      each((o) => {
        if (!o.isMesh || o.userData.isOutline || !o.geometry || !o.geometry.attributes.position) return;
        const pos = o.geometry.attributes.position, copies = o.isInstancedMesh ? o.count : 1;
        for (let k = 0; k < copies; k++) {
          wm.copy(o.matrixWorld); if (o.isInstancedMesh) { o.getMatrixAt(k, im); wm.multiply(im); }
          for (let i = 0; i < pos.count; i += stride) corners.push(v.fromBufferAttribute(pos, i).applyMatrix4(wm).clone());
        }
      });
      if (built.bounds) for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) corners.push(new THREE.Vector3(built.bounds[x][0], built.bounds[y][1], built.bounds[z][2]).sub(center));
      if (!corners.length) for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) corners.push(new THREE.Vector3(x, y, z).sub(center));
    }
    const fitDist = (view = spec.view, points = corners) => {
      const th = Math.tan((camera.fov * DEG) / 2), asp = Math.max(0.1, camera.aspect || 1.6);
      const dir = dirOf(view), right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir);
      if (right.lengthSq() < 1e-6) right.set(1, 0, 0); else right.normalize();
      const up = new THREE.Vector3().crossVectors(dir, right).normalize();
      let d = radius * 1.1;
      for (const c of points) {
        const depth = ortho ? 0 : c.dot(dir);
        d = Math.max(d, depth + Math.abs(c.dot(up)) / th, depth + Math.abs(c.dot(right)) / (th * asp));
      }
      return d * 1.08 + 0.04 * radius;
    };
    let homeDist = fitDist();
    camera.position.copy(dirOf(spec.view).multiplyScalar(homeDist));
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.08; controls.screenSpacePanning = true;
    controls.rotateSpeed = 0.7; controls.panSpeed = 0.7; controls.zoomSpeed = 0.8;
    controls.minDistance = radius * 0.6; controls.maxDistance = Math.max(radius * 9, homeDist * 3.5);
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.autoRotate = !reduced && !(spec.steps && spec.steps.length) && spec.autoRotate !== false && !always;
    controls.autoRotateSpeed = 1.1;
    controls.enableZoom = false;
    canvas.style.touchAction = "pan-y";
    let interactive = false;
    // Capture phase: this must run BEFORE OrbitControls' own wheel handler (registered at construction), or the gate lags one event behind.
    canvas.addEventListener("wheel", (e) => { controls.enableZoom = interactive || e.ctrlKey || e.metaKey; }, { passive: true, capture: true });

    // Shadows. Every opaque lit surface casts and receives (parts shade each other as in any real render); glows, glass and outlines do not.
    root.traverse((o) => {
      if (!o.isMesh || o.userData.isOutline) return;
      const m = o.material;
      const lit = !!m && !!(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshToonMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial);
      o.castShadow = lit && (!m.transparent || m.opacity >= 0.9) && m.blending === THREE.NormalBlending;
      o.receiveShadow = lit;
    });
    // The key light's shadow camera is fitted to the model's bounding sphere (the model is centred on the origin here).
    key.castShadow = true;
    key.position.set(4, 7, 5).normalize().multiplyScalar(radius * 4);
    key.target.position.set(0, 0, 0); scene.add(key.target);
    {
      const sc = key.shadow.camera, ext = radius * 1.15, res = mobileOrWebKit || quality < 1 ? 1024 : 2048;
      sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = radius * 0.5; sc.far = radius * 8; sc.updateProjectionMatrix();
      key.shadow.mapSize.set(res, res);
      key.shadow.bias = -0.0005;
      key.shadow.normalBias = radius * 0.004;
      key.shadow.radius = 3;
    }
    // Ground: a shadow catcher under the model (only the shadow is drawn, the stage stays transparent). "floor": false removes it, and a
    // scene with its own ground receives the shadow on that ground instead.
    const grounded = spec.floor !== false && built.floor !== false && !(spec.environment && spec.environment.ground);
    if (grounded) {
      const catcher = new THREE.Mesh(new THREE.PlaneGeometry(radius * 8, radius * 8), new THREE.ShadowNodeMaterial({ transparent: true, opacity: THEME.light ? 0.2 : 0.38 }));
      catcher.rotation.x = -Math.PI / 2; catcher.position.y = box.min.y - center.y - radius * 0.002;
      catcher.receiveShadow = true; catcher.raycast = () => {}; catcher.userData.isGround = true;
      scene.add(catcher);
    }

    // labels (HTML overlay inside the stage, clamped so they can never be clipped or overlap the edge)
    // Numbered annotations: each labelled part gets a number (a beginner can follow 1, 2, 3...), a light highlight on hover, and on click
    // the camera zooms to it and a card at the bottom explains it.
    const labelEls = {}, labelInfo = {};
    let labelNo = 0;
    order.forEach((n) => {
      const u = n.userData;
      if (u.label && !labelEls[u.group]) {
        const e = el("button", "nx3d-label"); e.type = "button";
        const num = el("span", "nx3d-num", String(++labelNo)); e.appendChild(num); e.appendChild(el("span", "nx3d-lt", u.label));
        e.setAttribute("aria-label", labelNo + ". " + u.label + (u.desc ? ": " + u.desc : "") + ". Show this part.");
        e.style.visibility = "hidden"; stage.appendChild(e); labelEls[u.group] = e;
        labelInfo[u.group] = { n: labelNo, title: u.label, desc: (groups => u.desc)() || "", node: n };
      }
    });
    // Labels are always laid out as callouts: two tidy columns beside the model with a leader line to each part, never stacked on top of it.
    const callout = spec.labels === "callout" || spec.labels === "all" || !!built.callouts || !!built.labelsAlways;
    const labelsOn = spec.labels === "all" || spec.labels === "callout" || !!built.labelsAlways || !!built.callouts;
    let shown = new Set(labelsOn ? Object.keys(labelEls) : []);
    // Callout mode: labels sit in two tidy columns and a leader line points from each to its part (anatomy-diagram style).
    let lines = null;
    if (callout) { lines = document.createElementNS("http://www.w3.org/2000/svg", "svg"); lines.setAttribute("class", "nx3d-lines"); stage.appendChild(lines); }
    const leaders = {};
    // A narrow stage has no room for two columns of named pills beside the model: the pills shrink to their numbers and this key,
    // under the stage, names them (tap a name or a number: same card). Built once; shown only while the stage is narrow.
    let keyEl = null, compact = false;
    const modelBox = new THREE.Box3(), cornerV = new THREE.Vector3();
    if (callout && Object.keys(labelEls).length) {
      keyEl = el("div", "nx3d-key"); keyEl.setAttribute("role", "list"); keyEl.hidden = true;
      Object.keys(labelEls).sort((u, v) => labelInfo[u].n - labelInfo[v].n).forEach((g) => {
        const b = el("button", "nx3d-key-item"); b.type = "button"; b.setAttribute("role", "listitem");
        b.appendChild(el("span", "nx3d-num", String(labelInfo[g].n))); b.appendChild(el("span", "", labelInfo[g].title));
        b.addEventListener("click", (ev) => { ev.stopPropagation(); labelEls[g].click(); });
        keyEl.appendChild(b);
      });
      stage.after(keyEl);
    }

    // tweens
    const tweenTokens = { camera: 0, explode: 0, vars: 0 };
    const tween = (ms, fn, channel = "camera") => new Promise((resolve) => {
      const token = ++tweenTokens[channel], t0 = performance.now();
      if (reduced || ms <= 0) { fn(1); wake(); resolve(); return; }
      (function step(now) {
        if (token !== tweenTokens[channel]) { resolve(); return; }
        const p = Math.min(1, (now - t0) / ms);
        fn(easeInOut(p)); wake();
        if (p < 1) requestAnimationFrame(step); else resolve();
      })(t0);
    });
    let explode = 0;
    const setExplode = (f) => {
      const change = f - explode;
      explode = f;
      order.forEach((n) => {
        n.position.addScaledVector(n.userData.explodeVec, change);
        if (!n.matrixAutoUpdate) { n.matrix.setPosition(n.position); n.matrixWorldNeedsUpdate = true; }
      });
      wake();
    };
    let explodeBtn, explodeTarget = 0;
    const animateExplode = (target, ms) => {
      const from = explode;
      explodeTarget = clamp(Number(target) || 0, 0, 1);
      if (explodeBtn) {
        explodeBtn.textContent = explodeTarget ? "Contract" : "Explode";
        explodeBtn.title = explodeTarget ? "Contract parts" : "Explode into parts";
        explodeBtn.setAttribute("aria-label", explodeBtn.title);
        explodeBtn.setAttribute("aria-pressed", String(explodeTarget > 0));
      }
      return tween(from === explodeTarget ? 0 : ms, k => setExplode(from + (explodeTarget - from) * k), "explode");
    };
    const flyTo = (targetPos, lookAt, ms) => {
      const p0 = camera.position.clone(), t0 = controls.target.clone();
      return tween(ms || 900, (k) => { camera.position.lerpVectors(p0, targetPos, k); controls.target.lerpVectors(t0, lookAt, k); });
    };
    // Frame the focus as it will look AFTER the step's explode, so the camera never lands on a pose the parts have just left.
    const focusOn = (ids, explodeAt) => {
      const keep = explode, swap = explodeAt !== undefined && explodeAt !== keep;
      if (swap) setExplode(explodeAt);
      root.updateMatrixWorld(true);
      const b = new THREE.Box3(); let any = false;
      ids.forEach((id) => members(id).forEach((n) => { if (n.visible) { b.expandByObject(n); any = true; } }));
      if (swap) setExplode(keep);
      if (!any) return Promise.resolve();
      const c = b.getCenter(new THREE.Vector3()), size3 = b.getSize(new THREE.Vector3());
      const dir = camera.position.clone().sub(controls.target).normalize();
      const th = Math.tan((camera.fov * DEG) / 2), asp = Math.max(0.1, camera.aspect || 1.6);
      const dist = Math.min(controls.maxDistance, Math.max(controls.minDistance * 1.1, homeDist * 0.5, Math.max((size3.y * 0.5 * 1.3) / th, (Math.max(size3.x, size3.z) * 0.5 * 1.3) / (th * asp)) + Math.max(size3.x, size3.z) * 0.5));
      return flyTo(c.clone().add(dir.multiplyScalar(dist)), c, 900);
    };
    const highlight = (ids) => {
      const on = ids && ids.length ? new Set(ids.flatMap(id => entities.has(id) ? members(id).map(n => n.userData.id) : [id])) : null;
      // Materials are shared by group, so a material is lit if ANY part using it is lit.
      const litBy = new Map();
      order.forEach((n) => { const mm = n.userData.mesh.material; if (mm) litBy.set(mm, litBy.get(mm) || !on || on.has(n.userData.id) || on.has(n.userData.group)); });
      litBy.forEach((lit, m) => {
        if (m.userData.baseOpacity === undefined) { m.userData.baseOpacity = m.opacity === undefined ? 1 : m.opacity; m.userData.baseTransparent = !!m.transparent; m.userData.baseDepthWrite = m.depthWrite; }
        m.opacity = lit ? m.userData.baseOpacity : Math.min(m.userData.baseOpacity, toon ? 0.14 : 0.42);
        m.transparent = lit ? m.userData.baseTransparent : true;
        m.depthWrite = lit ? m.userData.baseDepthWrite : false;
        m.needsUpdate = true;
      });
      order.forEach((n) => { const ol = n.userData.mesh.userData.outline; if (!ol) return; const lit = !on || on.has(n.userData.id) || on.has(n.userData.group); ol.material = !on ? ol.userData.restMaterial : lit ? ol.userData.focusMaterial : INK_DIM; });
      shown = new Set(on ? Object.keys(labelEls).filter((g) => on.has(g) || (groups[g] || []).some((n) => on.has(n.userData.id))) : labelsOn ? Object.keys(labelEls) : []);
      wake();
    };
    const home = () => { touched = false; const d = dirOf(spec.view).multiplyScalar(homeDist); return flyTo(d, new THREE.Vector3(0, 0, 0), 700); };

    // ---------------------------------------------------------------- keyframe timeline and environment
    // tracks: { target: group | part id | "camera" | "sky" | "stars" | "ground", keys: [{ t, pos, rot, scale, opacity, color, ease }], follow, offset }.
    // A part track moves the part AND its children (the hierarchy), about the target's rest centre. Values are offsets from the rest pose.
    const TL = spec.timeline && Array.isArray(spec.timeline.tracks) && spec.timeline.tracks.length ? spec.timeline : null;
    const env = spec.environment || null;
    const envObj = {};
    if (env) {
      const groundY = box.min.y - center.y;
      if (env.sky) {
        envObj.sky = new THREE.Mesh(new THREE.SphereGeometry(280, 32, 16), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(env.sky), side: THREE.BackSide, depthWrite: false }));
        envObj.sky.renderOrder = -10; scene.add(envObj.sky);
      }
      if (env.ground) {
        envObj.ground = new THREE.Mesh(new THREE.CircleGeometry(160, 64), new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(typeof env.ground === "string" ? env.ground : "#3b4a35"), roughness: 1 }));
        envObj.ground.rotation.x = -Math.PI / 2; envObj.ground.position.y = groundY - 0.002; envObj.ground.receiveShadow = true; scene.add(envObj.ground);
      }
      if (env.stars) {
        const N = 360, g = new THREE.SphereGeometry(0.6, 6, 4), m = new THREE.MeshBasicNodeMaterial({ color: 0xffffff, transparent: true, opacity: env.sky ? 0 : 1, depthWrite: false });
        const inst = new THREE.InstancedMesh(g, m, N), mm = new THREE.Matrix4(); let sd = 7;
        const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
        for (let i = 0; i < N; i++) { const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = 250, s = Math.sqrt(1 - u * u); mm.makeScale(0.5 + rnd(), 0.5 + rnd(), 0.5 + rnd()).setPosition(Math.cos(th) * s * r, Math.abs(u) * r * 0.9 + 10, Math.sin(th) * s * r); inst.setMatrixAt(i, mm); }
        envObj.stars = inst; scene.add(inst);
      }
      if (env.clouds) {
        const cg = new THREE.Group(), cm = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.92 }); let sd = 11;
        const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
        for (let i = 0; i < 14; i++) { const c = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), cm); c.scale.set(2 + rnd() * 3, 0.7 + rnd() * 0.6, 1.5 + rnd() * 2); c.position.set((rnd() - 0.5) * 40, groundY + 10 + rnd() * 14, (rnd() - 0.5) * 30 - 6); cg.add(c); }
        envObj.clouds = cg; scene.add(cg);
      }
    }
    const easeOf = (e, u) => (e === "in" ? u * u * u : e === "out" ? 1 - Math.pow(1 - u, 3) : e === "inout" ? (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2) : e === "step" ? (u < 1 ? 0 : 1) : u);
    const asValue = (v) => (typeof v === "string" ? new THREE.Color(v) : v);
    const sample = (keys, t, field) => {
      const ks = keys.filter((k) => k[field] !== undefined);
      if (!ks.length) return undefined;
      if (t <= ks[0].t) return asValue(ks[0][field]);
      for (let i = 1; i < ks.length; i++) {
        if (t <= ks[i].t) {
          const a = ks[i - 1], b = ks[i], u = easeOf(b.ease || "inout", (t - a.t) / Math.max(1e-6, b.t - a.t)), va = a[field], vb = b[field];
          if (typeof va === "number") return va + (vb - va) * u;
          if (typeof va === "string") return new THREE.Color(va).lerp(new THREE.Color(vb), u);
          return [va[0] + (vb[0] - va[0]) * u, va[1] + (vb[1] - va[1]) * u, va[2] + (vb[2] - va[2]) * u];
        }
      }
      return asValue(ks[ks.length - 1][field]);
    };
    const subtree = (id, scope) => {
      const selected = scope==="part" ? (nodes[id]?[nodes[id]]:[]) : scope==="entity" ? (entities.get(id)||[]) : scope==="group" ? (groups[id]||[]) : members(id);
      const out = new Set(selected.filter(n => !n.userData.fixed));
      let grew = true;
      while (grew) { grew = false; order.forEach((n) => { const p = n.userData.parent && nodes[n.userData.parent]; if (p && out.has(p) && !out.has(n) && !n.userData.fixed) { out.add(n); grew = true; } }); }
      return [...out];
    };
    const semanticParent = (n) => n.userData.parent ? nodes[n.userData.parent] : undefined;
    const restFrame = (n) => {
      const { mesh, pivot } = n.userData;
      mesh.updateMatrix();
      if (!pivot) return mesh.matrix.clone();
      pivot.updateMatrix();
      return pivot.matrix.clone().multiply(mesh.matrix);
    };
    const drivers = new Map();
    for (const d of spec.drivers || []) {
      if (!nodes[d.source] || !nodes[d.target] || !d.origin || !d.sample || !d.sense || !d.direction) continue;
      const vec = a => new THREE.Vector3().fromArray(a);
      drivers.set(nodes[d.target], { ...d, source:nodes[d.source], sample:vec(d.sample), sense:vec(d.sense), axis:vec(d.direction),
        to:new THREE.Matrix4().makeTranslation(...d.origin), back:new THREE.Matrix4().makeTranslation(...d.origin.map(v=>-v)), tmp:new THREE.Vector3(), matrix:new THREE.Matrix4() });
    }
    const bindInverse = new Map(order.map((n) => [n, restFrame(n).invert()]));
    const tracks = TL ? TL.tracks.map((tr) => {
      const keys = (tr.keys || []).slice().sort((a, b) => a.t - b.t);
      if (!tr.scope && ["camera", "sky", "stars", "ground", "clouds"].includes(tr.target)) return { ...tr, keys, kind: tr.target };
      const ns = subtree(tr.target, tr.scope); if (!ns.length) return null;
      const b = new THREE.Box3(); ns.forEach((n) => b.expandByObject(n));
      const c = b.getCenter(new THREE.Vector3());
      let rail = null;
      if (tr.path) {
        // The path in scene coordinates: written points, or the ribbon part it rides on (its points placed by that part's transform).
        let pts = null, upHint = null;
        if (typeof tr.path === "string") {
          const rib = nodes[tr.path.slice(1)], rs = rib && (spec.parts || []).find((p) => p.id === rib.userData.id);
          if (rib && rs && Array.isArray(rs.points) && rs.points.length > 1) {
            const mm = restFrame(rib);
            pts = rs.points.map((q) => { const v = new THREE.Vector3(q[0], q[1], q[2] || 0).applyMatrix4(mm); return [v.x, v.y, v.z]; });
            upHint = new THREE.Vector3(...(Array.isArray(rs.up) ? rs.up : [0, 1, 0])).transformDirection(mm).toArray();
          }
        } else if (Array.isArray(tr.path) && tr.path.length > 1) pts = tr.path;
        if (pts) {
          const F = pathFrames(pts, upHint, 240);
          const axisOf = (a) => ({ x: [1, 0, 0], "-x": [-1, 0, 0], y: [0, 1, 0], "-y": [0, -1, 0], z: [0, 0, 1], "-z": [0, 0, -1] })[a] || [1, 0, 0];
          const f = new THREE.Vector3(...axisOf(tr.forward)), uL = Math.abs(f.y) > 0.5 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0), wL = new THREE.Vector3().crossVectors(f, uL);
          const Ml = new THREE.Matrix4().makeBasis(f, uL, wL).transpose();
          const Qs = F.T.map((T, i) => { const W = new THREE.Vector3().crossVectors(T, F.U[i]); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(T, F.U[i], W).multiply(Ml)); });
          // The rider's rest centre in scene coordinates (the root is shifted to centre the model): the target part's own centre, so
          // effects attached to it (jets, arrows) do not move the point that rides the path.
          const own = nodes[tr.target] ? new THREE.Box3().setFromObject(nodes[tr.target].userData.mesh) : null;
          const cr = own && !own.isEmpty() ? own.getCenter(new THREE.Vector3()) : c;
          rail = { F, Qs, cLocal: cr.clone().sub(root.position), ride: tr.ride || 0, face: tr.face !== "none", until: tr.faceUntil === undefined ? 1 : tr.faceUntil };
        }
      }
      const roots = [...ns].filter((n) => {
        for (let p = semanticParent(n), depth = 0; p && depth < order.length; p = semanticParent(p), depth++) if (ns.includes(p)) return false;
        return true;
      });
      const target = tr.scope && tr.scope!=="part" ? null : nodes[tr.target];
      const origin = target && ns.includes(target)
        ? (target.userData.pivot || target.userData.mesh).position.clone()
        : c.clone().sub(root.position);
      const bindRotation = tr.rotationSpace === "local" && target ? target.userData.mesh.quaternion.clone() : null;
      return { ...tr, keys, kind: "nodes", nodes: ns, roots, origin, c, rail, bindRotation, inverseBindRotation: bindRotation?.clone().invert() };
    }).filter(Boolean) : [];
    const tlDur = TL ? Math.max(0.5, TL.duration || Math.max(1, ...tracks.flatMap((tr) => tr.keys.map((k) => k.t)))) : 0;
    let motionPaused = reduced, scrub, playButton;
    let tlTime = 0, tlDriven = false; // driven = the story sets the time
    const M = new THREE.Matrix4(), T1 = new THREE.Matrix4(), T2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3(), nodeM = new Map(), worldMotion = new Map();
    let followLast = null;
    // cam: whether camera keys / follow apply. At rest (before play, after the story) the camera stays on the fitted view of the whole model.
    const applyTimeline = (t, cam = true, animTime = t) => {
      nodeM.clear();
      worldMotion.clear();
      for (const tr of tracks) {
        if (tr.kind !== "nodes") continue;
        const pos = sample(tr.keys, t, "pos") || [0, 0, 0], rot = sample(tr.keys, t, "rot"), sc = sample(tr.keys, t, "scale"), op = sample(tr.keys, t, "opacity");
        // "stretch": a spring compressing, a rope paying out, a muscle contracting. The part scales along its OWN main axis and its start end
        // stays where it is anchored, so only the free end moves (the wire keeps its thickness across the coil).
        const st = sample(tr.keys, t, "stretch");
        if (st !== undefined) for (const n of tr.nodes) {
          const m = n.userData.mesh;
          if (!m || !m.geometry) continue;
          const ax = /^(torus|ring|plane|extrude|gear)$/.test(n.userData.type || "") ? 2 : n.userData.type === "loft" ? 0 : 1;
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          const bb = m.geometry.boundingBox, lo = ax === 0 ? bb.min.x : ax === 1 ? bb.min.y : bb.min.z;
          const f = Math.max(0.05, st), bs = n.userData.baseScale || m.scale, base = n.userData.base || m.position;
          m.scale.copy(bs); m.scale.setComponent(ax, bs.getComponent(ax) * f);
          // keep the start end fixed: shift along the part's own axis by (1 - f) of the start's offset
          const dir = new THREE.Vector3(ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0).applyQuaternion(m.quaternion);
          m.position.copy(base).addScaledVector(dir, lo * bs.getComponent(ax) * (1 - f));
        }
        if (rot) E.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG); else E.set(0, 0, 0);
        Q.setFromEuler(E); S.setScalar(sc === undefined ? 1 : Math.max(0.001, sc));
        if (tr.rail) {
          // Along a path: the centre goes to the path point (lifted by `ride` along the path's up), the target faces along the path
          // until it lets go (`faceUntil`), and `rot` keys turn it in its own frame (a roll about its forward axis).
          const R = tr.rail, F = R.F, along = Math.max(0, Math.min(1, sample(tr.keys, t, "along") ?? 0));
          const at = (u) => { const x = u * F.samples, i = Math.min(F.samples - 1, Math.floor(x)); return { i, f: x - i }; };
          const a = at(along), pt = F.P[a.i].clone().lerp(F.P[a.i + 1], a.f), up = F.U[a.i].clone().lerp(F.U[a.i + 1], a.f).normalize();
          pt.addScaledVector(up, R.ride).add(P.set(pos[0], pos[1], pos[2]));
          const qf = new THREE.Quaternion();
          if (R.face) { const b = at(Math.min(along, R.until)); qf.slerpQuaternions(R.Qs[b.i], R.Qs[b.i + 1], b.f); }
          qf.multiply(Q);
          // translate(path point) * R * S * translate(-rest centre)
          M.compose(pt, qf, S).multiply(T1.makeTranslation(-R.cLocal.x, -R.cLocal.y, -R.cLocal.z));
        } else {
          if (tr.bindRotation) Q.premultiply(tr.bindRotation).multiply(tr.inverseBindRotation);
          // offset * translate(c) * R * S * translate(-c)
          M.makeTranslation(pos[0], pos[1], pos[2]).multiply(T1.makeTranslation(tr.origin.x, tr.origin.y, tr.origin.z)).multiply(T2.compose(P.set(0, 0, 0), Q, S)).multiply(T1.makeTranslation(-tr.origin.x, -tr.origin.y, -tr.origin.z));
        }
        tr.roots.forEach((n) => { const prev = nodeM.get(n); nodeM.set(n, prev ? M.clone().multiply(prev) : M.clone()); });
        if (op !== undefined) tr.nodes.forEach((n) => { const mat = n.userData.mesh.material; if (!mat || mat.userData.baseOpacity === undefined) return; mat.transparent = op < 0.999 || mat.userData.baseTransparent; mat.opacity = Math.min(mat.userData.baseOpacity, op); const ol = n.userData.mesh.userData.outline; if (ol) ol.visible = op > 0.6; });
      }
      const resolveMotion = (n) => {
        if (worldMotion.has(n)) return worldMotion.get(n);
        worldMotion.set(n, new THREE.Matrix4()); // defensive guard for legacy invalid trees
        // A flat render wrapper receives the deformation of its semantic ancestors in order.
        // Its own shape-scale lives in the mesh and does not scale the children at rest.
        const parent = semanticParent(n);
        const frame = parent && parent !== n ? resolveMotion(parent).clone() : new THREE.Matrix4();
        const d = drivers.get(n);
        if (d && !n.userData.fixed) {
          const source = resolveMotion(d.source);
          const signal = d.input==="angle" ? (d.source.userData.motorAngle || 0)
            : d.tmp.copy(d.sample).applyMatrix4(source).sub(d.sample).dot(d.sense);
          let u = clamp((signal-d.range[0])/(d.range[1]-d.range[0]),0,1);
          if (d.curve==="smooth") u=u*u*(3-2*u);
          if (d.curve==="step") u=u>=1?1:0;
          const value=d.values[0]+u*(d.values[1]-d.values[0]);
          if (d.output==="rotate") frame.multiply(d.to).multiply(d.matrix.makeRotationAxis(d.axis,value*DEG)).multiply(d.back);
          else frame.multiply(d.matrix.makeTranslation(d.tmp.copy(d.axis).multiplyScalar(value)));
        }
        const authored = nodeM.get(n);
        if (authored) frame.multiply(authored);
        frame.decompose(n.position, n.quaternion, n.scale);
        if (n.userData.explodeVec && explode) n.position.addScaledVector(n.userData.explodeVec, explode);
        n.matrixAutoUpdate = false;
        n.matrix.copy(frame).setPosition(n.position);
        n.matrixWorldNeedsUpdate = true;
        const a = n.userData.anim;
        if (a && !n.userData.fixed && !(a.inherited && parent)) {
          applyAnim(n, animTime, frame.elements[12]);
          frame.multiply(restFrame(n).multiply(bindInverse.get(n)));
        }
        worldMotion.set(n, frame);
        return frame;
      };
      order.forEach(resolveMotion);
      for (const tr of tracks) {
        if (tr.kind === "sky" && envObj.sky) { const c = sample(tr.keys, t, "color"); if (c) envObj.sky.material.color.copy(c); }
        else if (tr.kind === "stars" && envObj.stars) { const o = sample(tr.keys, t, "opacity"); if (o !== undefined) envObj.stars.material.opacity = o; }
        else if (tr.kind === "ground" && envObj.ground) { const o = sample(tr.keys, t, "opacity"); if (o !== undefined) { envObj.ground.material.transparent = o < 1; envObj.ground.material.opacity = o; } }
        else if (tr.kind === "clouds" && envObj.clouds) { const o = sample(tr.keys, t, "opacity"); if (o !== undefined) envObj.clouds.children[0].material.opacity = o; }
        else if (tr.kind === "camera") {
          if (!cam) continue;
          if (tr.follow) {
            // follow a moving part: the camera keeps the viewer's own orbit and just travels with the target
            const ft = tracks.find((x) => x.kind === "nodes" && x.target === tr.follow) || tracks.find((x) => x.kind === "nodes" && x.nodes.some((n) => n.userData.group === tr.follow || n.userData.id === tr.follow));
            if (ft) {
              const now = ft.c.clone().sub(root.position).applyMatrix4(worldMotion.get(ft.roots[0]) || new THREE.Matrix4()).add(root.position);
              if (followLast) { const d = now.clone().sub(followLast); camera.position.add(d); controls.target.add(d); }
              else if (!touched && Array.isArray(tr.offset)) { controls.target.copy(now); camera.position.copy(now).add(new THREE.Vector3(...tr.offset)); }
              followLast = now;
            }
          } else if (!touched) {
            const cp = sample(tr.keys, t, "pos"), la = sample(tr.keys, t, "lookAt");
            if (cp) camera.position.set(cp[0], cp[1], cp[2]); if (la) controls.target.set(la[0], la[1], la[2]);
          }
        }
      }
      solveLinks();
    };
    if (TL) for (const tr of tracks) if (tr.kind === "camera" && tr.follow) controls.maxDistance = Math.max(controls.maxDistance, 400);

    // activity: render only while something changes or someone is watching
    let dirty = true, lastWake = performance.now(), storyPlaying = false, hover = false;
    function wake() { dirty = true; lastWake = performance.now(); }
    let touched = false;
    // A story with a timeline drives it: steps without `at` are spread evenly over the timeline, so the animation never runs on its
    // own behind a paused story (the model stays whole and still until the reader presses play).
    // Camera constraint (the default while an animation plays, like a Track-To + framing constraint in Blender): the camera binds to the
    // SUBJECT (the current step's focus, else whatever the timeline moves, else the whole model). Every frame the target glides to the
    // subject's centre (the camera travels with it, keeping the viewer's angle) and the distance eases to the framing distance for its
    // size. When the next step names another part the camera eases over to it. A camera track written by the author always wins.
    const hasCamTrack = TL ? tracks.some((tr) => tr.kind === "camera") : false;
    const movingNodes = TL ? [...new Set(tracks.filter((tr) => tr.kind === "nodes" && tr.keys.some((k) => Array.isArray(k.pos))).flatMap((tr) => tr.nodes))] : [];
    let camFocus = null;
    const subjBox = new THREE.Box3(), subjC = new THREE.Vector3(), subjS = new THREE.Vector3(), camDir = new THREE.Vector3();
    const followSubject = (dt) => {
      subjBox.makeEmpty();
      if (camFocus) camFocus.forEach((id) => members(id).forEach((n) => { if (n.visible) subjBox.expandByObject(n); }));
      if (subjBox.isEmpty()) movingNodes.forEach((n) => subjBox.expandByObject(n));
      if (subjBox.isEmpty()) subjBox.setFromObject(root);
      if (subjBox.isEmpty()) return;
      subjBox.getCenter(subjC); subjBox.getSize(subjS);
      const k = 1 - Math.exp(-Math.min(0.1, dt) * 3.2);
      const dx = (subjC.x - controls.target.x) * k, dy = (subjC.y - controls.target.y) * k, dz = (subjC.z - controls.target.z) * k;
      controls.target.x += dx; controls.target.y += dy; controls.target.z += dz;
      camera.position.x += dx; camera.position.y += dy; camera.position.z += dz;
      if (touched) return; // the viewer chose the angle and the zoom: only travel with the subject
      const th = Math.tan((camera.fov * DEG) / 2), asp = Math.max(0.1, camera.aspect || 1.6), wide = Math.max(subjS.x, subjS.z);
      const fit = Math.min(controls.maxDistance, Math.max(controls.minDistance * 1.1, Math.max((subjS.y * 0.5 * 1.35) / th, (wide * 0.5 * 1.35) / (th * asp)) + wide * 0.5));
      camDir.copy(camera.position).sub(controls.target);
      const d = camDir.length() || 1;
      camera.position.copy(controls.target).add(camDir.multiplyScalar((d + (fit - d) * k) / d));
    };
    const specSteps = Array.isArray(spec.steps) ? spec.steps : [];
    if (TL && specSteps.length && !specSteps.some((st) => typeof st.at === "number")) specSteps.forEach((st, k) => { if (st && typeof st === "object") st.at = +(k * tlDur / specSteps.length).toFixed(3); });
    const storyDrives = Boolean(TL && specSteps.length);
    // A scene that moves is framed for its whole motion: the home view covers where every part goes over the timeline (a car that
    // starts further back, a rocket that climbs), not only the rest pose, so nothing important starts or ends off screen.
    if (TL) {
      const span = new THREE.Box3();
      for (let k = 0; k <= 16; k++) { applyTimeline((tlDur * k) / 16, false); root.updateMatrixWorld(true); span.expandByObject(root); }
      // A journey much longer than the model (a jet flying off, a train leaving) is not framed whole: that shrinks the model to a dot.
      // The home view frames the model; while it plays, the camera travels with it (followSubject).
      const spanSize = span.getSize(new THREE.Vector3()).length(), restSize = size.length();
      if (!span.isEmpty() && spanSize <= restSize * 2.5) {
        const before = corners.length;
        for (const x of [span.min.x, span.max.x]) for (const y of [span.min.y, span.max.y]) for (const z of [span.min.z, span.max.z]) corners.push(new THREE.Vector3(x, y, z));
        if (corners.length > before) { homeDist = Math.min(homeDist * 2.2, fitDist()); if (!touched) camera.position.copy(dirOf(spec.view).multiplyScalar(homeDist)); }
      }
    }
    if (TL) applyTimeline(0, !storyDrives);
    controls.addEventListener("start", () => { ++tweenTokens.camera; controls.autoRotate = false; touched = true; wake(); });
    controls.addEventListener("change", wake);
    // The idle turntable pauses while a mouse is over the model, so its numbered labels hold still to be read and clicked.
    let spinPaused = false;
    stage.addEventListener("pointerenter", (e) => { hover = true; if (e.pointerType === "mouse" && controls.autoRotate) { controls.autoRotate = false; spinPaused = true; } wake(); });
    stage.addEventListener("pointerleave", () => { hover = false; if (spinPaused && !touched) controls.autoRotate = true; spinPaused = false; wake(); });

    // Formula overlay: LaTeX typeset by KaTeX (when loaded) in a corner card; steps can change it.
    const fEl = el("div", "nx3d-formula"); stage.appendChild(fEl);
    const showFormula = (tex) => {
      if (!tex) { fEl.classList.remove("nx3d-on"); return; }
      fEl.textContent = ""; const span = el("span", "nx-math"); span.setAttribute("data-nx-math", tex); span.textContent = tex; fEl.appendChild(span);
      if (window.NXMath) window.NXMath.render();
      fEl.classList.add("nx3d-on");
    };
    showFormula(spec.formula);
    // toolbar
    const hint = el("span", "nx3d-hint nx3d-hud");
    canvas.setAttribute("aria-description", "Drag to rotate, Ctrl or Cmd and scroll to zoom, Shift and drag to pan, double-click to reset.");
    const viewbar = el("div", "nx3d-viewbar"); viewbar.setAttribute("role", "toolbar"); viewbar.setAttribute("aria-label", "View");
    const vbtn = (label, title, fn, pressed) => { const b = el("button", "nx3d-vbtn", label); b.type = "button"; b.title = title; b.setAttribute("aria-label", title); if (pressed !== undefined) b.setAttribute("aria-pressed", String(!!pressed)); b.addEventListener("click", (e) => { e.stopPropagation(); fn(b); }); viewbar.appendChild(b); return b; };
    let isolated = "";
    const ownership = el("select", "nx3d-ownership");
    const mask = new Map(order.map(n => [n,n.visible]));
    const syncVisibility = () => {
      const keep = isolated && new Set(entities.get(isolated));
      for (const n of order) n.visible = mask.get(n) && (!keep || keep.has(n));
      for (const object of Object.values(envObj)) object.visible = !isolated;
      wake();
    };
    const isolate = (id = "") => {
      if (id && !entities.has(id)) return false;
      closeInfo();
      isolated = id;
      ownership.value = id;
      syncVisibility();
      selectView(selectedView);
      return true;
    };
    if (entities.size) {
      ownership.setAttribute("aria-label", "Isolate assembly");
      const option = (key, title) => { const opt = el("option", "", title); opt.value = key; ownership.appendChild(opt); };
      option("", "All objects");
      for (const path of [...entities.keys()].sort()) {
        const names = path.split("/").map(word => word.replace(/[-_]/g, " ").replace(/^./, c => c.toUpperCase()));
        option(path, names.join(" / "));
      }
      ownership.addEventListener("change", () => isolate(ownership.value));
      viewbar.appendChild(ownership);
    }
    let selectedView = spec.view || built.view || "iso";
    const viewBtns = {};
    const selectView = (v) => {
      touched = true;
      controls.autoRotate = false;
      selectedView = v;
      for (const [key, button] of Object.entries(viewBtns)) button.setAttribute("aria-pressed", String(key === v));
      let points = corners;
      const lookAt = new THREE.Vector3();
      if (explodeTarget || isolated) {
        const keep = explode;
        setExplode(explodeTarget);
        const bounds = new THREE.Box3();
        root.updateMatrixWorld(true);
        for (const n of order) if (n.visible) bounds.expandByObject(n);
        if (bounds.isEmpty()) bounds.setFromObject(root);
        bounds.getCenter(lookAt);
        setExplode(keep);
        points = [];
        for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) points.push(new THREE.Vector3(x,y,z).sub(lookAt));
      }
      const dist = fitDist(v, points);
      controls.maxDistance = Math.max(controls.maxDistance, dist * 2);
      return flyTo(dirOf(v).multiplyScalar(dist).add(lookAt), lookAt, 700);
    };
    const setInteractive = (on) => {
      interactive = on;
      controls.enableZoom = on;
      canvas.style.touchAction = on ? "none" : "pan-y";
      touchBtn.setAttribute("aria-pressed", String(on));
    };
    const touchBtn = vbtn("Interact", "Enable pinch-zoom and pan on touch screens", () => setInteractive(!interactive), false);
    if (gKeys.length > 1) explodeBtn = vbtn("Explode", "Explode into parts", () => {
      animateExplode(explodeTarget ? 0 : 1, 800);
      if (explodeTarget) focusOn(gKeys, explodeTarget);
      else selectView(selectedView);
    }, false);
    viewbar.appendChild(el("span", "nx3d-vsep"));
    const setProjection = (value) => {
      ortho = value;
      camBtn.textContent = ortho ? "Ortho" : "Persp";
      camBtn.setAttribute("aria-pressed", String(ortho));
      homeDist = fitDist();
      wake();
    };
    const camBtn = vbtn(ortho ? "Ortho" : "Persp", "Switch between perspective and orthographic", () => setProjection(!ortho), ortho);
    viewbar.appendChild(el("span", "nx3d-vsep"));
    for (const [v, label, title] of [["iso", "Iso", "Isometric view"], ["front", "Front", "Front view"], ["side", "Side", "Side view"], ["top", "Top", "Top view"]]) {
      viewBtns[v] = vbtn(label, title, () => selectView(v), selectedView === v);
    }
    viewbar.appendChild(el("span", "nx3d-vsep"));
    const setPaused = value => {
      motionPaused = value;
      if (playButton) {
        playButton.textContent = value ? "Play" : "Pause";
        playButton.setAttribute("aria-label", value ? "Play animation" : "Pause animation");
      }
      wake();
    };
    if (TL && !storyDrives) {
      const strip = el("div", "nx3d-playback");
      playButton = el("button", "nx3d-vbtn"); playButton.type = "button";
      playButton.addEventListener("click", () => {
        if (motionPaused && tlTime >= tlDur) tlTime = 0;
        tlDriven = false;
        setPaused(!motionPaused);
      });
      scrub = el("input", ""); scrub.type = "range"; scrub.min = "0"; scrub.max = String(tlDur); scrub.step = "0.01"; scrub.value = "0";
      scrub.setAttribute("aria-label", "Animation time in seconds");
      scrub.addEventListener("input", () => seekTo(scrub.valueAsNumber));
      strip.append(playButton, scrub);
      bar.appendChild(strip);
      setPaused(motionPaused);
    }
    const resetView = () => {
      isolated = ""; ownership.value = "";
      if (scrub) { tlTime = 0; tlDriven = false; followLast = null; applyTimeline(0, false); scrub.value = "0"; }
      if (story) story.pause();
      closeInfo();
      setInteractive(false);
      animateExplode(0, 0);
      setProjection(spec.camera === "orthographic");
      highlight(null);
      order.forEach((n, i) => mask.set(n, initialVisible[i])); syncVisibility();
      selectView(spec.view || built.view || "iso");
      touched = false;
    };
    vbtn("\u21BA", "Reset view", resetView);
    if (window.parent && window.parent !== window) vbtn("\u2922", "Open full screen", () => { try { window.parent.postMessage({ type: "netra-artifact:action", action: "expand", payload: {} }, "*"); } catch (e) { /* no host */ } });
    bar.prepend(viewbar);
    // Variables: sliders bound to the formulas and physics in the scene (angle, learning rate, length...). Deterministic: the same value always gives the same picture.
    const varDefs = (Array.isArray(spec.vars) && spec.vars.length ? spec.vars : built.vars || []).slice(0, 4);
    const scope = {};
    varDefs.forEach((v) => { scope[v.name] = clamp(v.value, v.min, v.max); });
    const inputs = {};
    let hudAt = 0;
    const updateHud = () => { if (built.hud) hint.textContent = built.hud(scope); };
    if (varDefs.length) {
      const box = el("div", "nx3d-vars");
      varDefs.forEach((v) => {
        const row = el("label", "nx3d-var"), name = el("span", "nx3d-var-name", v.label || v.name), input = document.createElement("input"), out = el("output", "nx3d-var-out");
        input.type = "range"; input.min = String(v.min); input.max = String(v.max); input.step = String(v.step || (v.max - v.min) / 100); input.value = String(scope[v.name]);
        input.setAttribute("aria-label", v.label || v.name);
        out.textContent = (+input.value).toFixed(2).replace(/\.?0+$/, "");
        input.addEventListener("input", () => { scope[v.name] = +input.value; out.textContent = (+input.value).toFixed(2).replace(/\.?0+$/, ""); if (built.onVars) built.onVars(scope); updateHud(); wake(); });
        inputs[v.name] = { input, out };
        row.appendChild(name); row.appendChild(input); row.appendChild(out); box.appendChild(row);
      });
      host.insertBefore(box, bar);
      if (built.onVars) built.onVars(scope);
    }
    const setVars = (target) => {
      const from = {}; Object.keys(target).forEach((k) => { if (k in scope) from[k] = scope[k]; });
      return tween(900, (k) => { Object.keys(from).forEach((n) => { scope[n] = from[n] + (clamp(target[n], +inputs[n].input.min, +inputs[n].input.max) - from[n]) * k; inputs[n].input.value = String(scope[n]); inputs[n].out.textContent = scope[n].toFixed(2).replace(/\.?0+$/, ""); }); if (built.onVars) built.onVars(scope); updateHud(); }, "vars");
    };
    updateHud();
    if (built.hud) stage.appendChild(hint);
    canvas.addEventListener("dblclick", resetView);

    // narration: reuse the story player (top-right play, timeline, word highlight) but drive the 3D camera instead of the DOM camera
    let story = null;
    const steps = Array.isArray(spec.steps) ? spec.steps.slice(0, 10) : [];
    const initialVisible = order.map((n) => n.visible);
    const applyStep = (s, index) => {
      if (s.formula !== undefined || spec.formula) showFormula(s.formula || spec.formula);
      const ids = s.focus ? [].concat(s.focus) : null;
      highlight(ids && ids.length ? ids : s.highlight ? [].concat(s.highlight) : null);
      // Story edits are cumulative from rest, so backward seeks do not keep later visibility changes.
      const prior = steps.slice(0, index + 1);
      const target = clamp(prior.findLast((step) => step.explode !== undefined)?.explode ?? 0, 0, 1);
      animateExplode(target, 900);
      order.forEach((n, i) => mask.set(n, initialVisible[i])); syncVisibility();
      for (const step of prior) {
        for (const [names, visible] of [[step.show, true], [step.hide, false]]) {
          for (const id of names || []) members(id).forEach(n => mask.set(n, visible));
        }
      }
      syncVisibility();
      if (s.vars && varDefs.length) setVars(s.vars);
      if (storyDrives && !hasCamTrack && !(s.camera && Array.isArray(s.camera.pos))) { camFocus = ids && ids.length ? ids : null; return; }
      if (s.camera && Array.isArray(s.camera.pos)) flyTo(new THREE.Vector3(...vec(s.camera.pos)), new THREE.Vector3(...vec(s.camera.target, [0, 0, 0])), 1100);
      else if (ids && ids.length) focusOn(ids, target);
      else if (target > 0) focusOn(gKeys, target);
      else if (s.view) flyTo(dirOf(s.view).multiplyScalar(fitDist(s.view)), new THREE.Vector3(0, 0, 0), 900);
      else home();
    };
    // Before the first play and after the last step the WHOLE model is shown: every part visible at full opacity, nothing exploded or dimmed, the camera at home.
    const rest = () => {
      order.forEach((n, i) => mask.set(n, initialVisible[i])); syncVisibility();
      highlight(null);
      animateExplode(0, 600);
      if (spec.formula) showFormula(spec.formula);
      home();
    };
    if (steps.length && window.NX && window.NX.story) {
      story = window.NX.story(host, { camera: false, steps: steps.map((s) => ({ title: s.title, text: s.text, ms: s.ms })), render: (_s, i) => { applyStep(steps[i], i); }, onRest: () => { camFocus = null; if (TL) { tlDriven = false; tlTime = 0; followLast = null; applyTimeline(0, false); } rest(); },
        progress: (i, p) => {
          if (!TL || !steps.some((s) => typeof s.at === "number")) return;
          // the story drives the timeline: step i runs from its `at` to the next step's (the slider scrubs the whole animation)
          tlDriven = true;
          const a = typeof steps[i].at === "number" ? steps[i].at : (i / steps.length) * tlDur;
          const b = i + 1 < steps.length && typeof steps[i + 1].at === "number" ? steps[i + 1].at : tlDur;
          tlTime = a + (b - a) * p; wake();
        } });
      // Use normal flow. A wrapping caption must never reduce the camera's usable viewport.
      const sHead = host.querySelector(".nx-story-head"), sCap = host.querySelector(".nx-story-cap");
      if (sHead) { sHead.classList.add("nx3d-story-head"); stage.before(sHead); }
      if (sCap) { sCap.classList.add("nx3d-cap"); stage.after(sCap); }
      if (story) { const mo = new MutationObserver(() => { storyPlaying = host.hasAttribute("data-playing"); wake(); }); mo.observe(host, { attributes: true, attributeFilter: ["data-playing"] }); }
    }

    // sizing
    const resize = () => {
      const w = Math.max(40, stage.clientWidth), h = Math.max(40, stage.clientHeight);
      renderer.setSize(w, h, false); camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const before = homeDist; homeDist = fitDist();
      // Keep the framing on resize unless the viewer has already moved the camera.
      if (!touched) { const d = camera.position.clone().sub(controls.target).normalize().multiplyScalar(homeDist); camera.position.copy(controls.target).add(d); }
      else if (Math.abs(before - homeDist) > 0.01) controls.maxDistance = Math.max(controls.maxDistance, homeDist * 2);
      wake();
    };
    const sizing = new ResizeObserver(resize);
    sizing.observe(stage);
    const chromeSizing = new ResizeObserver(() => { if (fillMode) requestAnimationFrame(applyFill); });
    chromeSizing.observe(host);
    resize();

    // loop
    const tmp = new THREE.Vector3();
    let last = performance.now(), t = 0;
    const loopFn = (now) => {
      // The loop can be called without a timestamp (first frame, some backends): never let a NaN poison the clock.
      now = typeof now === "number" && Number.isFinite(now) ? now : performance.now();
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
      const reduced = document.documentElement.classList.contains("nx-reduce"); if (reduced) controls.autoRotate = false;
      const animating = !document.hidden && !reduced && (always || storyPlaying || hover || now - lastWake < 9000 || controls.autoRotate);
      if (animating) t += dt;
      if (TL && !tlDriven && !storyDrives && !motionPaused && !document.hidden) {
        tlTime += dt;
        if (tlTime >= tlDur) {
          tlTime = TL.loop === false ? tlDur : tlTime % tlDur;
          if (TL.loop === false) setPaused(true);
        }
        if (scrub) scrub.value = String(tlTime);
        dirty = true;
      }
      if (tlDriven || animating || (TL && dirty)) {
        const time = storyDrives && !tlDriven ? 0 : tlTime;
        // A story can hold the keyframes at zero before playback. Its independent
        // motors still run, while explicit playback and scrubbing stay deterministic.
        applyTimeline(time, !storyDrives || tlDriven, TL && (!storyDrives || tlDriven) ? time : t);
        if (TL && tlDriven && storyDrives && !isolated && !hasCamTrack) followSubject(dt);
      }
      if (animating) { if (built.frame) { try { built.frame(t, dt, scope); } catch (e) { built.frame = null; /* a broken asset must never stop the render loop */ } } if (built.hud && now - hudAt > 250) { hudAt = now; updateHud(); } if (root.userData.anim) applyAnim({ userData: { anim: root.userData.anim, mesh: root, base: rootBase, baseScale: rootScale } }, t); dirty = true; }
      if (!dirty) return;
      controls.update();
      if (links.length) solveLinks();
      renderer.render(scene, viewCam());
      dirty = false;
      // labels
      const rc = viewCam();
      const w = stage.clientWidth, h = stage.clientHeight;
      const capH = 0, topPad = 8;
      const placed = [];
      Object.keys(labelEls).forEach((g) => {
        const e = labelEls[g];
        if (!shown.has(g) || !groups[g].some(n => n.visible)) { e.style.visibility = "hidden"; return; }
        const b = new THREE.Box3(); groups[g].forEach((n) => { if (n.visible) b.expandByObject(n); });
        // A spread-out group (lights at both ends, four brake discs) has its centre in empty space or inside another part: the leader then
        // points at the part that carries the label instead.
        b.getCenter(tmp);
        const own = labelInfo[g] && labelInfo[g].node;
        if (own && own.visible && groups[g].length > 1 && !groups[g].some((n) => n.visible && new THREE.Box3().setFromObject(n).expandByScalar(1e-3).containsPoint(tmp))) new THREE.Box3().setFromObject(own).getCenter(tmp);
        tmp.project(rc);
        if (tmp.z > 1) { e.style.visibility = "hidden"; return; }
        // A part that is off the stage or hidden behind the caption gets no label (no leader line running through the caption).
        const sx = (tmp.x * 0.5 + 0.5) * w, sy = (-tmp.y * 0.5 + 0.5) * h;
        if (sx < -4 || sx > w + 4 || sy < -4 || sy > h - capH + 2) { e.style.visibility = "hidden"; return; }
        const pad = 10, lw = e.offsetWidth / 2 + pad, lh = e.offsetHeight + pad;
        placed.push({ e, lw, lh, x: Math.min(w - lw, Math.max(lw, (tmp.x * 0.5 + 0.5) * w)), y: Math.min(h - 6, Math.max(lh + 4, (-tmp.y * 0.5 + 0.5) * h)) });
      });
      if (callout) {
        // Narrow stage: number badges plus the key under the stage. Wide stage: named pills.
        const narrow = w < 560;
        if (narrow !== compact) { compact = narrow; stage.classList.toggle("nx3d-compact", compact); if (keyEl) keyEl.hidden = !compact; placed.forEach((p) => { p.lw = p.e.offsetWidth / 2 + 10; }); }
        // The model's horizontal extent on screen: the columns sit just outside it, so leaders stay short on a wide stage.
        modelBox.makeEmpty(); order.forEach((n) => { if (n.visible && !(n.userData.anim && /^(travel|orbit)$/.test(n.userData.anim.type))) modelBox.expandByObject(n); });
        let mx0 = w / 2, mx1 = w / 2;
        if (!modelBox.isEmpty()) { mx0 = Infinity; mx1 = -Infinity; for (let i = 0; i < 8; i++) { cornerV.set(i & 1 ? modelBox.max.x : modelBox.min.x, i & 2 ? modelBox.max.y : modelBox.min.y, i & 4 ? modelBox.max.z : modelBox.min.z).project(rc); const sx = (cornerV.x * 0.5 + 0.5) * w; mx0 = Math.min(mx0, sx); mx1 = Math.max(mx1, sx); } }
        // Two columns, sorted by height, spaced evenly; a line from each label to the point it names. Always inside the stage.
        const cols = { L: [], R: [] };
        placed.forEach((p) => { p.px = p.x; p.py = p.y; (p.px < w / 2 ? cols.L : cols.R).push(p); });
        // A tall, thin model puts every point near the middle: balance the columns (leftmost half left, the rest right).
        if (Math.abs(cols.L.length - cols.R.length) > 2) {
          const all = placed.slice().sort((a, b) => a.px - b.px || a.py - b.py), half = Math.ceil(all.length / 2);
          cols.L = all.slice(0, half); cols.R = all.slice(half);
        }
        ["L", "R"].forEach((side) => {
          const list = cols[side].sort((a, b) => a.py - b.py), gap = compact ? 26 : 30, floor = h - capH - 22;
          let y = topPad;
          list.forEach((p) => { const target = Math.max(p.py - p.lh * 0.6, y); p.ly = Math.min(target, floor); y = p.ly + gap; });
          for (let i = list.length - 2; i >= 0; i--) if (list[i].ly > list[i + 1].ly - gap) list[i].ly = Math.max(topPad, list[i + 1].ly - gap);
        });
        const used = new Set();
        ["L", "R"].forEach((side) => cols[side].forEach((p) => {
          const lw2 = p.e.offsetWidth || Math.max(24, p.lw * 2 - 20), lh2 = p.e.offsetHeight || 24, reach = compact ? 10 : 26;
          // right-aligned against the model on the left, left-aligned on the right; strictly clamped inside the stage
          const rawX = side === "L" ? Math.min(w / 2 - lw2 - 4, mx0 - reach - lw2) : Math.max(w / 2 + 4, mx1 + reach);
          const xEdge = Math.max(8, Math.min(Math.max(8, w - 8 - lw2), rawX));
          const ly = Math.max(topPad, Math.min(Math.max(topPad, h - capH - lh2 - 8), p.ly));
          const anchor = side === "L" ? xEdge + lw2 : xEdge;
          p.e.style.transform = "translate(" + xEdge + "px," + ly + "px)"; p.e.style.visibility = "visible";
          const key = p.e.textContent;
          let ln = leaders[key];
          if (!ln) { ln = leaders[key] = { line: document.createElementNS("http://www.w3.org/2000/svg", "line"), dot: document.createElementNS("http://www.w3.org/2000/svg", "circle") }; ln.line.setAttribute("class", "nx3d-leader"); ln.dot.setAttribute("class", "nx3d-dot"); ln.dot.setAttribute("r", "3.5"); lines.appendChild(ln.line); lines.appendChild(ln.dot); }
          const ay = ly + lh2 / 2;
          ln.line.setAttribute("x1", anchor); ln.line.setAttribute("y1", ay); ln.line.setAttribute("x2", p.px); ln.line.setAttribute("y2", p.py);
          ln.dot.setAttribute("cx", p.px); ln.dot.setAttribute("cy", p.py); ln.line.style.display = ln.dot.style.display = "";
          used.add(key);
        }));
        Object.keys(leaders).forEach((k) => { if (!used.has(k)) leaders[k].line.style.display = leaders[k].dot.style.display = "none"; });
        return;
      }
      // De-overlap deterministically: top to bottom, push a label down until it clears every label it overlaps, then clamp inside the stage.
      placed.sort((a, b) => a.y - b.y);
      placed.forEach((p, i) => {
        for (let j = 0; j < i; j++) {
          const q = placed[j];
          if (Math.abs(p.x - q.x) < p.lw + q.lw && p.y - q.y < p.lh) p.y = q.y + p.lh;
        }
        p.y = Math.min(h - 6, p.y);
      });
      placed.forEach((p) => { p.e.style.transform = "translate(" + p.x + "px," + p.y + "px) translate(-50%,-125%)"; p.e.style.visibility = "visible"; });
    };
    renderer.setAnimationLoop(loopFn);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });
    controls.target.set(0, 0, 0);
    wake();
    const loadingEl = stage.querySelector(".nx3d-loading"); if (loadingEl) loadingEl.remove();
    // annotation interactions
    let infoEl = null, infoFor = null;
    const outlineGroup = (g, on) => (groups[g] || []).forEach((n) => { const ol = n.userData.mesh.userData.outline; if (ol && infoFor !== g) ol.material = on ? ol.userData.focusMaterial : ol.userData.restMaterial; });
    const closeInfo = () => { if (!infoEl) return; infoEl.remove(); infoEl = null; const g = infoFor; infoFor = null; stage.classList.remove("nx3d-info-open"); if (labelEls[g]) labelEls[g].setAttribute("aria-pressed", "false"); highlight(null); home(); wake(); };
    const openInfo = (g) => {
      if (infoFor === g) return closeInfo();
      if (infoFor) Object.keys(labelEls).forEach((k) => labelEls[k].setAttribute("aria-pressed", "false"));
      if (infoEl) infoEl.remove();
      Object.keys(labelEls).forEach((k) => labelEls[k].setAttribute("aria-pressed", String(k === g)));
      infoFor = g;
      const info = labelInfo[g] || { n: "", title: g, desc: "" };
      const firstWithDesc = (groups[g] || []).find((n) => n.userData.desc);
      infoEl = el("div", "nx3d-info"); infoEl.setAttribute("role", "dialog"); infoEl.setAttribute("aria-label", info.title);
      const head = el("div", "nx3d-info-head"); head.appendChild(el("span", "nx3d-num", String(info.n))); head.appendChild(el("strong", "", info.title));
      const x = el("button", "nx3d-info-x", "\u00D7"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.addEventListener("click", (e) => { e.stopPropagation(); closeInfo(); }); head.appendChild(x);
      infoEl.appendChild(head);
      // the explanation, with [[group]] / [[group|words]] turned into links to other parts (built as elements: model text is never parsed as HTML)
      const text = (firstWithDesc && firstWithDesc.userData.desc) || info.desc || "";
      const p = el("p", "");
      if (text) {
        const re = /\[\[([a-z0-9_-]+)(?:\|([^\]]{1,40}))?\]\]/gi; let last = 0, m;
        while ((m = re.exec(text))) {
          if (m.index > last) p.appendChild(document.createTextNode(text.slice(last, m.index)));
          const target = m[1].toLowerCase(), words = m[2] || (labelInfo[target] ? labelInfo[target].title : target).toLowerCase();
          if (labelEls[target]) { const a = el("button", "nx3d-link", words); a.type = "button"; a.addEventListener("click", (e) => { e.stopPropagation(); openInfo(target); }); p.appendChild(a); }
          else p.appendChild(document.createTextNode(words));
          last = re.lastIndex;
        }
        if (last < text.length) p.appendChild(document.createTextNode(text.slice(last)));
      } else p.textContent = "Part " + info.n + " of the model. Drag to look around it.";
      infoEl.appendChild(p);
      // walk the parts in order: 1, 2, 3...
      const keys = Object.keys(labelEls).sort((u, v) => (labelInfo[u] ? labelInfo[u].n : 0) - (labelInfo[v] ? labelInfo[v].n : 0)), at = keys.indexOf(g);
      if (keys.length > 1) {
        const nav = el("div", "nx3d-info-nav");
        const step = (d) => { const k = keys[(at + d + keys.length) % keys.length]; openInfo(k); };
        const prev = el("button", "nx3d-info-step", "\u2190 " + (labelInfo[keys[(at - 1 + keys.length) % keys.length]] || {}).title); prev.type = "button"; prev.addEventListener("click", (e) => { e.stopPropagation(); step(-1); });
        const next = el("button", "nx3d-info-step", (labelInfo[keys[(at + 1) % keys.length]] || {}).title + " \u2192"); next.type = "button"; next.addEventListener("click", (e) => { e.stopPropagation(); step(1); });
        nav.appendChild(prev); nav.appendChild(el("span", "nx3d-info-pos", (at + 1) + " / " + keys.length)); nav.appendChild(next);
        infoEl.appendChild(nav);
      }
      stage.after(infoEl); stage.classList.add("nx3d-info-open");
      highlight([g]); focusOn([g], explode); wake();
    };
    Object.keys(labelEls).forEach((g) => {
      const e = labelEls[g];
      e.addEventListener("click", (ev) => { ev.stopPropagation(); openInfo(g); });
      e.addEventListener("mouseenter", () => { outlineGroup(g, true); wake(); });
      e.addEventListener("mouseleave", () => { outlineGroup(g, false); wake(); });
    });
    host.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") closeInfo();
      else if (infoFor && (ev.key === "ArrowRight" || ev.key === "ArrowLeft")) { const keys = Object.keys(labelEls).sort((u, v) => labelInfo[u].n - labelInfo[v].n), at = keys.indexOf(infoFor); openInfo(keys[(at + (ev.key === "ArrowRight" ? 1 : -1) + keys.length) % keys.length]); }
    });
    if (!toon) setTimeout(attachEnvironment, 60);

    const framing = () => { // fraction of parts whose world bounding box lies fully inside the view: 1 = framed
      root.updateMatrixWorld(true); camera.updateMatrixWorld(true);
      const activeCamera = viewCam();
      let total = 0, inside = 0;
      const box = new THREE.Box3(), v = new THREE.Vector3();
      order.forEach((n) => {
        const m = n.userData.mesh; if (!m || !m.visible) return;
        box.setFromObject(m); if (box.isEmpty()) return;
        let ok = true;
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) { v.set(x, y, z).project(activeCamera); if (Math.abs(v.x) > 1.03 || Math.abs(v.y) > 1.03 || v.z >= 1) ok = false; }
        total++; if (ok) inside++;
      });
      return total ? inside / total : 1;
    };
    // A look from a named viewpoint, as pixels: coverage, whether the model touches the frame edge (cropped), colour variety, and a small PNG.
    // This is the 3D self-check's "screenshot": the reviewer sees what a person would see, from several sides, without leaving the frame.
    const snapshot = (viewName, size) => {
      const px = Math.max(64, Math.min(384, size || 192));
      const prevPos = camera.position.clone(), prevTarget = controls.target.clone();
      // Measure the MODEL: floor, sky, ground, clouds and fog are hidden while the pixels are read (they would count as "model").
      const hidden = [], prevBg = scene.background, prevFog = scene.fog;
      try {
        scene.children.forEach((c) => { if (c !== root && !c.isLight && c.visible) { c.visible = false; hidden.push(c); } });
        scene.background = null; scene.fog = null;
        camera.position.copy(dirOf(viewName || "iso").multiplyScalar(homeDist)); controls.target.set(0, 0, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true);
        renderer.render(scene, viewCam());
        const w = px, h = Math.max(48, Math.round((px * canvas.height) / Math.max(1, canvas.width)));
        const c2 = document.createElement("canvas"); c2.width = w; c2.height = h;
        const ctx = c2.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(canvas, 0, 0, w, h);
        const d = ctx.getImageData(0, 0, w, h).data;
        let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1; const buckets = new Set();
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (d[i + 3] > 24) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; buckets.add((d[i] >> 5) + "," + (d[i + 1] >> 5) + "," + (d[i + 2] >> 5)); } }
        const out = { view: viewName || "iso", w, h, coverage: n / (w * h), bbox: n ? [x0, y0, x1, y1] : null, cropped: n > 0 && (x0 <= 1 || y0 <= 1 || x1 >= w - 2 || y1 >= h - 2), colours: buckets.size, png: c2.toDataURL("image/png") };
        return out;
      } catch (e) {
        return { view: viewName || "iso", error: String(e && e.message || e), coverage: 0, cropped: false, colours: 0 };
      } finally {
        hidden.forEach((c) => { c.visible = true; }); scene.background = prevBg; scene.fog = prevFog;
        camera.position.copy(prevPos); controls.target.copy(prevTarget); camera.lookAt(controls.target); controls.update(); renderer.render(scene, viewCam()); wake();
      }
    };
    // Keyframe sampling for the tester: the scene at time t, seen through the camera a viewer would have while it plays (follow / camera
    // keys applied), with each group's world position and whether it is on screen or under the ground. Restores everything afterwards.
    const keyTimes = TL ? [...new Set([0, tlDur, ...tracks.flatMap((tr) => (tr.keys || []).map((k) => +k.t))])].filter((t) => Number.isFinite(t) && t >= 0 && t <= tlDur).sort((a, b) => a - b) : [];
    const sampleAt = (t, size) => {
      const px = Math.max(64, Math.min(320, size || 160));
      const prevPos = camera.position.clone(), prevTarget = controls.target.clone(), prevFollow = followLast;
      try {
        followLast = null; applyTimeline(Math.max(0, Math.min(tlDur, t)), true); root.updateMatrixWorld(true);
        camera.lookAt(controls.target); camera.updateMatrixWorld(true);
        const vc = viewCam(); renderer.render(scene, vc);
        const w = px, h = Math.max(48, Math.round((px * canvas.height) / Math.max(1, canvas.width)));
        const c2 = document.createElement("canvas"); c2.width = w; c2.height = h;
        const ctx = c2.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(canvas, 0, 0, w, h);
        const d = ctx.getImageData(0, 0, w, h).data;
        let n = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
        // the sky and ground fill the frame, so "model pixels" are judged by projecting the model itself, not by alpha
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (d[i + 3] > 24) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
        const out = {};
        const groundY = envObj.ground ? envObj.ground.position.y : null;
        let onScreen = 0, total = 0;
        Object.keys(groups).slice(0, 24).forEach((g) => {
          const b = new THREE.Box3(); groups[g].forEach((nd) => b.expandByObject(nd));
          if (b.isEmpty()) return;
          const c = b.getCenter(new THREE.Vector3()), pr = c.clone().project(vc);
          const vis = Math.abs(pr.x) <= 1.02 && Math.abs(pr.y) <= 1.02 && pr.z < 1;
          total++; if (vis) onScreen++;
          out[g] = { c: [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2)], onScreen: vis, ...(groundY !== null && b.min.y < groundY - 0.05 ? { underground: true } : {}) };
        });
        const box = new THREE.Box3().setFromObject(root), sz = box.getSize(new THREE.Vector3());
        return { t: +(+t).toFixed(2), w, h, onScreen, total, size: +Math.max(sz.x, sz.y, sz.z).toFixed(2), groups: out, png: c2.toDataURL("image/png") };
      } catch (e) {
        return { t, error: String(e && e.message || e) };
      } finally {
        followLast = prevFollow; applyTimeline(tlDriven ? tlTime : 0, tlDriven || !storyDrives); root.updateMatrixWorld(true);
        camera.position.copy(prevPos); controls.target.copy(prevTarget); camera.lookAt(controls.target); controls.update(); renderer.render(scene, viewCam()); wake();
      }
    };
    // A contact sheet for the reviewer (how an agent checks its own 3D work): one labelled grid image with the model from six sides and,
    // when it moves, frames sampled across its animation, all from the home distance. One image a vision model reads in one look.
    // Restores camera, follow state and playback time afterwards.
    const sheet = (o) => {
      o = o || {};
      const cell = Math.max(140, Math.min(280, o.cell || 220)), ch = Math.round(cell * 0.72), lab = 18;
      const views = ["iso", "front", "side", "top", "back", "left"];
      const frames = TL && tlDur > 0 ? Array.from({ length: 6 }, (_, k) => +((tlDur * k) / 5).toFixed(2)) : [];
      const items = views.map((v) => ({ kind: "view", v })).concat(frames.map((t) => ({ kind: "frame", t })));
      const cols = 3, rows = Math.ceil(items.length / cols);
      const G = document.createElement("canvas"); G.width = cell * cols; G.height = rows * (ch + lab);
      const g = G.getContext("2d");
      g.fillStyle = "#1c1c1f"; g.fillRect(0, 0, G.width, G.height);
      const prevPos = camera.position.clone(), prevTarget = controls.target.clone(), prevFollow = followLast;
      const hidden = [], prevBg = scene.background, prevFog = scene.fog;
      try {
        followLast = null;
        scene.children.forEach((c) => { if (c !== root && !c.isLight && c.visible) { c.visible = false; hidden.push(c); } });
        scene.background = null; scene.fog = null;
        items.forEach((it, i) => {
          if (it.kind === "frame") { applyTimeline(Math.max(0, Math.min(tlDur, it.t)), false); root.updateMatrixWorld(true); }
          else if (TL) { applyTimeline(0, false); root.updateMatrixWorld(true); }
          // animation frames follow the model wherever it has gone (a takeoff, a journey), at the home distance, like the live camera
          const aim = new THREE.Vector3();
          if (it.kind === "frame") { const bx = new THREE.Box3().setFromObject(root); if (!bx.isEmpty()) bx.getCenter(aim); }
          camera.position.copy(dirOf(it.kind === "view" ? it.v : "iso").multiplyScalar(homeDist)).add(aim); controls.target.copy(aim); camera.lookAt(aim); camera.updateMatrixWorld(true);
          renderer.render(scene, viewCam());
          const x = (i % cols) * cell, y = Math.floor(i / cols) * (ch + lab);
          g.drawImage(canvas, x, y + lab, cell, ch);
          g.fillStyle = it.kind === "frame" ? "#f0b48f" : "#d8dbe2"; g.font = "600 12px system-ui, sans-serif";
          g.fillText(it.kind === "view" ? `view: ${it.v}` : `animation t = ${it.t}s`, x + 6, y + 13);
          g.strokeStyle = "#3a3a40"; g.strokeRect(x + 0.5, y + 0.5, cell - 1, ch + lab - 1);
        });
        return { png: G.toDataURL("image/jpeg", 0.82), views: views.length, frames: frames.length, w: G.width, h: G.height };
      } catch (e) {
        return { error: String(e && e.message || e) };
      } finally {
        hidden.forEach((c) => { c.visible = true; }); scene.background = prevBg; scene.fog = prevFog;
        followLast = prevFollow; if (TL) applyTimeline(tlDriven ? tlTime : 0, tlDriven || !storyDrives); root.updateMatrixWorld(true);
        camera.position.copy(prevPos); controls.target.copy(prevTarget); camera.lookAt(controls.target); controls.update(); renderer.render(scene, viewCam()); wake();
      }
    };
    // Where every part is at time t (scene coordinates: position and orientation of each part), without disturbing playback. The tester
    // and invariant checks use it to sample motion over time (rigid groups stay rigid, riders stay on their paths).
    const poseAt = (at, ids) => {
      const prevFollow = followLast;
      try {
        followLast = null; applyTimeline(TL ? Math.max(0, Math.min(tlDur, at)) : Math.max(0, at), false); root.updateMatrixWorld(true);
        const worldToScene = root.matrixWorld.clone().invert();
        const rootQ = root.getWorldQuaternion(new THREE.Quaternion()).invert(), out = {};
        for (const id of ids || Object.keys(nodes)) {
          const n = nodes[id]; if (!n) continue;
          const m = n.userData.mesh, c = root.worldToLocal(m.getWorldPosition(new THREE.Vector3())), q = rootQ.clone().multiply(m.getWorldQuaternion(new THREE.Quaternion()));
          out[id] = { pos: c.toArray(), quat: q.toArray(), matrix: worldToScene.clone().multiply(m.matrixWorld).toArray(), parent: n.userData.parent || null };
        }
        return out;
      } finally {
        followLast = prevFollow; applyTimeline(storyDrives && !tlDriven ? 0 : tlTime, false, TL && (!storyDrives || tlDriven) ? tlTime : t); root.updateMatrixWorld(true); wake();
      }
    };
    // Hold the scene at time t (a scrubber, a test, a "show me the moment it lets go" link). Playback resumes from there on play.
    const seekTo = (t) => { tlDriven = true; tlTime = Math.max(0, Math.min(tlDur, Number(t) || 0)); if (scrub) { setPaused(true); scrub.value = String(tlTime); } followLast = null; applyTimeline(tlTime, true); root.updateMatrixWorld(true); wake(); return tlTime; };
    const timelineApi = TL ? { duration: tlDur, keyTimes, sample: sampleAt, pose: poseAt, seek: seekTo } : null;
    const destroy = () => {
      if (!api.ready) return;
      api.ready = false;
      window.removeEventListener("pagehide", onHide);
      sizing.disconnect(); chromeSizing.disconnect(); controls.dispose();
      const at = NX3D.scenes.indexOf(api);
      if (at >= 0) NX3D.scenes.splice(at, 1);
      host.removeAttribute("data-nx3d-ready");
      releaseRenderer(renderer);
    };
    const onHide = (event) => { if (!event.persisted) destroy(); };
    // Parts whose geometry could not be built (a failing generator) are listed, never replaced by another shape.
    const errors = order.map((n) => n.userData.mesh && n.userData.mesh.geometry && n.userData.mesh.geometry.userData && n.userData.mesh.geometry.userData.error).filter(Boolean);
    const api = { destroy, snapshot, sheet, framing, host, spec, scope, built, renderer, scene, camera, controls, nodes, groups, entities, isolate, root, poseAt, setExplode: (v) => animateExplode(v, 0), highlight, focusOn, home, backend: renderer.backend && renderer.backend.constructor && renderer.backend.constructor.name, story, timeline: timelineApi, grounded, errors, ready: true };
    NX3D.scenes.push(api);
    for (const detail of errors) host.dispatchEvent(new CustomEvent("nx3d-error", { detail }));
    host.setAttribute("data-nx3d-ready", "1");
    host.dispatchEvent(new CustomEvent("nx3d-ready", { detail: api }));
    window.addEventListener("pagehide", onHide);
    return api;
  } catch (err) {
    return fail(host, err && err.message ? err.message : "3D unavailable", labelsList);
  }
}

function fail(host, message, labels) {
  host.setAttribute("data-nx3d-failed", message);
  if (!host.querySelector(".nx3d-fallback")) {
    const box = el("div", "nx3d-fallback");
    box.appendChild(el("strong", "", "3D preview unavailable"));
    box.appendChild(el("span", "", labels && labels.length ? "Parts: " + labels.join(", ") + "." : message));
    const retry = el("button", "nx3d-btn", "Try again"); retry.type = "button";
    retry.addEventListener("click", () => { host.removeAttribute("data-nx3d-failed"); host.removeAttribute("data-nx3d-ready"); try { const sp = JSON.parse(host.getAttribute("data-spec") || "{}"); sp.renderer = "webgl"; host.setAttribute("data-spec", JSON.stringify(sp)); } catch (e) { /* keep the spec */ } host.textContent = ""; mount(host); });
    box.appendChild(retry);
    host.textContent = ""; host.appendChild(box);
  }
  NX3D.scenes.push({ host, ready: false, error: message });
  host.dispatchEvent(new CustomEvent("nx3d-ready", { detail: { ready: false, error: message } }));
  return null;
}


// ------------------------------------------------------------------ live viewer: watch the model being built, edited and taken apart
// An empty stage that fills as the stream arrives: parts grow in (parents first), change by morphing, and shrink away when deleted, with a layers
// panel that lists each part's stack (primitive, modifiers, edits, booleans). When the build ends, the finished scene is mounted offscreen and
// crossfaded in, so nothing flashes, reloads or restarts. The same viewer overlays an already-mounted scene for live edits.
/**
 * Release per-view resources. Cached geometry and material templates belong to the module.
 */
function releaseRenderer(r) {
  try { r.setAnimationLoop(null); } catch (e) { /* stopped */ }
  const gl = r.backend && r.backend.gl;
  const release = () => { try { gl?.getExtension("WEBGL_lose_context")?.loseContext(); } catch (e) { /* gone */ } };
  try { Promise.resolve(r.dispose()).then(release, release); } catch (e) { release(); }
}
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };

async function mountLive(host, spec, seed) {
  const viewer = { host, spec, closed: false };
  try {
    const overlay = !!seed;
    const layer = el("div", "nx3d-live"); // the live layer: over the scene it edits, or the whole host when building from empty
    if (overlay) { layer.style.cssText = "position:absolute;inset:0;z-index:5"; host.style.position = "relative"; }
    host.style.setProperty("--nx3d-h", clamp(spec.height || 380, 220, 560) + "px");
    const stage = el("div", "nx3d-stage"), badge = el("div", "nx3d-live-badge"), panel = el("div", "nx3d-layers");
    badge.setAttribute("role", "status"); badge.appendChild(el("span", "nx3d-live-dot")); const badgeText = el("span", "", overlay ? "Editing…" : "Building…"); badge.appendChild(badgeText);
    // one quiet state while it builds ("Building…" / "Editing…"): the part list is tracked but not shown
    stage.appendChild(badge);
    layer.appendChild(stage);
    if (overlay) host.appendChild(layer); else { host.textContent = ""; host.appendChild(layer); }
    const { renderer } = await createRenderer(spec);
    const canvas = renderer.domElement;
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", (spec.title || "3D model") + " being built.");
    stage.insertBefore(canvas, badge);
    const scene = new THREE.Scene();
    addStageLights(scene, spec.look);
    const root = new THREE.Group(); scene.add(root);
    if (seed && seed.rootPos) root.position.fromArray(seed.rootPos);
    // an empty stage is a faint grid: the "blank scene" of a modeller
    const grid = new THREE.GridHelper(8, 16, 0x8892b0, 0x8892b0); grid.material.transparent = true; grid.material.opacity = 0.16; grid.material.depthWrite = false; if (!overlay) scene.add(grid);
    const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 500);
    const dir = new THREE.Vector3(...(VIEWS[spec.view] || VIEWS.iso)).normalize();
    camera.position.copy(dir.clone().multiplyScalar(8));
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enableZoom = false; controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    canvas.style.touchAction = "pan-y";
    let touched = false;
    controls.addEventListener("start", () => { touched = true; });
    if (seed && seed.camera) { camera.position.fromArray(seed.camera.pos); controls.target.fromArray(seed.camera.target); touched = true; }
    const toon = spec.look === "toon";
    const entries = new Map(); // id -> { node, ps, stack }
    const tweens = new Set();
    const now = () => performance.now();
    const anim = (ms, fn, done) => { const t0 = now(), tw = { step: (t) => { const k = Math.min(1, (t - t0) / ms); fn(k); if (k >= 1) { tweens.delete(tw); if (done) done(); } } }; tweens.add(tw); return tw; };
    const modelBox = new THREE.Box3(), tmpV = new THREE.Vector3();
    const measure = () => { root.updateMatrixWorld(true); modelBox.makeEmpty(); entries.forEach((e) => { if (!e.leaving) modelBox.expandByObject(e.node); }); return !modelBox.isEmpty(); };
    // the camera eases toward a frame that holds everything built so far, until the viewer takes over
    let goal = { target: new THREE.Vector3(), dist: 8 };
    const refit = () => {
      if (!measure()) return;
      const c = modelBox.getCenter(new THREE.Vector3()), sz = modelBox.getSize(tmpV), r = Math.max(0.6, sz.length() / 2);
      const th = Math.tan((camera.fov * DEG) / 2), asp = Math.max(0.1, camera.aspect || 1.6);
      goal = { target: c, dist: Math.max(r * 1.15 / Math.min(th, th * asp), 2.2) * 1.18 };
    };
    const layerStack = (ps) => ps.stack || [ps.base ? ps.base.type : ps.type].filter(Boolean);
    const rows = new Map();
    const paintRow = (id, e, hot) => {
      let row = rows.get(id);
      if (!row) { row = el("div", "nx3d-layer"); row.addEventListener("click", () => highlightOne(id)); panel.appendChild(row); rows.set(id, row); while (panel.children.length > 9) { const f = panel.firstChild; for (const [k, v] of rows) if (v === f) rows.delete(k); panel.removeChild(f); } }
      row.textContent = "";
      row.appendChild(el("b", "", (e.ps.label || id).slice(0, 18)));
      layerStack(e.ps).forEach((t, i) => { row.appendChild(el("i", "", "›")); row.appendChild(el("span", i === 0 ? "nx3d-chip base" : "nx3d-chip", String(t).slice(0, 22))); });
      row.classList.toggle("hot", !!hot);
      if (hot) setTimeout(() => row.classList.remove("hot"), 1400);
    };
    const dropRow = (id) => { const row = rows.get(id); if (row) { row.classList.add("gone"); setTimeout(() => { if (row.parentNode) row.parentNode.removeChild(row); rows.delete(id); }, 400); } };
    const highlightOne = (id) => { entries.forEach((e, k) => { const o = e.node.userData.mesh.userData.outline; if (o) o.material = k === id ? o.userData.focusMaterial : o.userData.restMaterial; }); setTimeout(() => entries.forEach((e) => { const o = e.node.userData.mesh.userData.outline; if (o) o.material = o.userData.restMaterial; }), 1600); };
    const tipRadius = () => (measure() ? Math.max(1, modelBox.getSize(tmpV).length() / 2) : 1.5);
    const make = (ps, i) => {
        const node = buildPart(ps, i, spec.materials);
      finishSurfaces(node, tipRadius(), toon);
      // a generator streams in as a marker, then its real shape replaces it as soon as it has loaded
      if (ps.type === "proc" && ps.code && typeof PROC_FNS.get(String(ps.code).slice(0, 48000)) !== "function") {
        loadProc(ps.code).then(() => { const m = node.userData.mesh; if (m) m.geometry = geometryOf(ps); }, () => {});
      }
      return node;
    };
    const grow = (node, from, ms) => { const m = node.userData.mesh, target = m.scale.clone(); m.scale.copy(target).multiplyScalar(from); return anim(ms, (k) => { m.scale.copy(target).multiplyScalar(from + (1 - from) * easeOutBack(k)); }); };
    const ops = {
      meta(o) { const set = o.set || {}; for (const k of Object.keys(set)) spec[k] = set[k]; if (set.title) canvas.setAttribute("aria-label", String(set.title)); },
      add(o) {
        const ps = o.part; if (!ps || !ps.id || entries.has(ps.id)) return;
        if (entries.size >= MAX_PARTS) {
          host.dispatchEvent(new CustomEvent("nx3d-error", {detail:{code:"part-limit",id:ps.id,limit:MAX_PARTS}}));
          return;
        }
        const node = make(ps, entries.size); root.add(node);
        const e = { node, ps, stack: o.stack }; if (o.stack) e.ps = { ...ps, stack: o.stack };
        entries.set(ps.id, e);
        if (!o.instant) grow(node, 0.02, 420);
        paintRow(ps.id, e, !o.instant); refit();
      },
      update(o) {
        const ps = o.part, e = ps && entries.get(ps.id); if (!e) return ops.add(o);
        const next = { ...ps, ...(o.stack ? { stack: o.stack } : e.ps.stack ? { stack: e.ps.stack } : {}) };
        const pivotChanged = JSON.stringify([next.pivotLocal, next.anim?.pivot]) !== JSON.stringify([e.ps.pivotLocal, e.ps.anim?.pivot]);
        const localPivotMoved = next.pivotLocal && ["pos", "rot", "quat", "scale"].some((key) => JSON.stringify(next[key]) !== JSON.stringify(e.ps[key]));
        if (geomKeyOf(next) !== geomKeyOf(e.ps) || pivotChanged || localPivotMoved) {
          // the shape changed (a modifier was applied, a boolean cut, a size changed): swap geometry in place and pulse, so it reads as a morph
          const fresh = make(next, 0), oldNode = e.node;
          root.add(fresh); root.remove(oldNode);
          disposeNode(oldNode);
          e.node = fresh; e.ps = next;
          if (!o.instant) grow(fresh, 0.9, 280);
        } else {
          // only pose or look changed: tween the existing mesh toward the new pose
          const tmp = buildPart(next, 0, spec.materials), m = e.node.userData.mesh, t = tmp.userData.mesh;
          const p0 = m.position.clone(), q0 = m.quaternion.clone(), s0 = m.scale.clone(), c0 = m.material.color ? m.material.color.clone() : null;
          const toColor = t.material && t.material.color ? t.material.color.clone() : null;
          e.ps = next;
          if (t.material && t.material !== m.material) {
            const previous = m.material;
            m.material = toon ? toonOf(t.material) : t.material;
            if (m.material !== previous) previous.dispose();
          }
          if (t.isInstancedMesh) { t.geometry.dispose(); t.dispose(); }
          if (o.instant) { m.position.copy(t.position); m.quaternion.copy(t.quaternion); m.scale.copy(t.scale); }
          else anim(420, (k) => { const u = k * k * (3 - 2 * k); m.position.lerpVectors(p0, t.position, u); m.quaternion.slerpQuaternions(q0, t.quaternion, u); m.scale.lerpVectors(s0, t.scale, u); });
          void c0; void toColor;
        }
        paintRow(ps.id, e, !o.instant); refit();
      },
      remove(o) {
        const e = entries.get(o.id); if (!e) return;
        e.leaving = true;
        const m = e.node.userData.mesh, s0 = m.scale.clone();
        const finish = () => { root.remove(e.node); disposeNode(e.node); entries.delete(o.id); refit(); };
        if (o.instant) finish(); else anim(320, (k) => { m.scale.copy(s0).multiplyScalar(Math.max(0.001, 1 - k)); }, finish);
        dropRow(o.id); refit();
      },
    };
    const disposeNode = (n) => {
      const mesh = n.userData.mesh;
      if (!mesh) return;
      mesh.material.dispose();
      if (mesh.isInstancedMesh) { mesh.geometry.dispose(); mesh.dispose(); }
    };
    // seed (an edit overlay starts as an exact copy of the scene it sits on)
    if (seed) { (seed.parts || []).forEach((ps) => ops.add({ part: ps, instant: true })); }
    if (seed) refit();
    const queue = []; let nextAt = 0, finalizing = false, closed = false;
    const size = () => { const w = Math.max(1, stage.clientWidth), h = Math.max(1, stage.clientHeight); renderer.setSize(w, h, false); canvas.style.width = "100%"; canvas.style.height = "100%"; camera.aspect = w / h; camera.updateProjectionMatrix(); };
    let ro; try { ro = new ResizeObserver(size); ro.observe(stage); } catch (e) { addEventListener("resize", size); }
    size();
    const loop = () => {
      if (closed) return;
      const t = now();
      tweens.forEach((tw) => tw.step(t));
      // pacing: one step at a time so each is visible; a backlog (or the final scene waiting) speeds it up
      const batch = finalizing ? Math.max(1,Math.ceil(queue.length / 10)) : 1;
      if (queue.length && t >= nextAt) for (let k=0; k<batch && queue.length; k++) {
        const o = queue.shift();
        const fast = queue.length > 6 || finalizing;
        try { if (o.op === "set") finalizeNow(o.spec); else if (ops[o.op]) ops[o.op](fast ? { ...o, instant: queue.length > 14 } : o); } catch (e) { /* one bad step never stops the build */ }
        nextAt = t + (fast ? 45 : o.op === "add" ? 300 : 380);
      }
      if (!touched && entries.size) {
        controls.target.lerp(goal.target, 0.08);
        const want = camera.position.clone().sub(controls.target).normalize().multiplyScalar(goal.dist).add(controls.target);
        camera.position.lerp(want, 0.06);
      }
      controls.update();
      renderer.render(scene, camera);
    };
    renderer.setAnimationLoop(loop);
    const dispose = () => {
      if (closed) return;
      closed = true; viewer.closed = true;
      window.removeEventListener("pagehide", onHide);
      removeEventListener("resize", size); ro?.disconnect(); controls.dispose();
      entries.forEach((e) => disposeNode(e.node)); entries.clear(); queue.length = 0;
      releaseRenderer(renderer);
    };
    const onHide = (event) => { if (!event.persisted) dispose(); };
    window.addEventListener("pagehide", onHide);
    // the finished scene: mount it offscreen in the same frame, wait until it is ready, then crossfade. A failure falls back to a plain mount.
    const finalizeNow = async (finalSpec) => {
      if (viewer.finalizing) return; viewer.finalizing = true;
      badgeText.textContent = "Finishing…";
      const S = document.createElement("div");
      S.className = "nx3d"; S.setAttribute("data-nx3d", "1"); S.setAttribute("data-spec", JSON.stringify({ ...finalSpec, live: undefined }));
      S.style.cssText = "position:absolute;left:0;top:0;width:100%;opacity:0;transition:opacity .35s ease";
      host.style.position = "relative"; host.appendChild(S);
      const ready = new Promise((res) => { S.addEventListener("nx3d-ready", res, { once: true }); setTimeout(res, 15000); });
      try { await mountStatic(S); await ready; } catch (e) { /* handled below */ }
      if (S.hasAttribute("data-nx3d-failed")) { dispose(); host.removeChild(layer); S.style.cssText = ""; host.setAttribute("data-nx3d-ready", "1"); return; }
      S.style.opacity = "1";
      setTimeout(() => {
        // retire the scene this one replaces (its renderer stops; it leaves the registry)
        if (viewer.replaces) { try { viewer.replaces.destroy && viewer.replaces.destroy(); } catch (e) { /* gone */ } const i = NX3D.scenes.indexOf(viewer.replaces); if (i >= 0) NX3D.scenes.splice(i, 1); }
        dispose();
        Array.from(host.children).forEach((c) => { if (c !== S) host.removeChild(c); });
        S.style.cssText = "";
        host.setAttribute("data-nx3d-ready", "1"); host.__nx3dLive = null;
        host.dispatchEvent(new CustomEvent("nx3d-ready", { detail: { ready: true, live: true } }));
      }, 380);
    };
    viewer.feed = (list) => {
      if (closed) return;
      const arr = list.slice();
      // A cold GPU can receive a complete build before its first frame. Preserve the build.
      const lastSet = arr.map((o) => o.op).lastIndexOf("set");
      const replay = (reduced || arr.slice(0,lastSet).some(o => o.op === "set")) && lastSet >= 0 && !entries.size && !queue.length;
      if (replay) { arr.splice(0, lastSet); }
      arr.forEach((o) => { if (o.op === "set") finalizing = true; queue.push(o); });
    };
    viewer.entries = entries; viewer.dispose = dispose; viewer.layer = layer;
    host.__nx3dLive = viewer;
    return viewer;
  } catch (e) {
    return fail(host, "The live 3D view could not start", []);
  }
}

/** Deliver streamed build/edit steps to the scene in this frame. Serialised, tolerant, and safe to call with the whole history each time. */
let liveSeen = 0;
function liveDeliver(list) {
  const fresh = list.slice(liveSeen); if (!fresh.length) return; liveSeen = list.length;
  const host = document.querySelector(".nx3d[data-nx3d]");
  if (!host) { NX3D.queued = list; liveSeen = 0; return; }
  const run = async () => {
    let v = host.__nx3dLive;
    if (!v || v.closed) {
      // a finished scene being edited: overlay a live viewer that starts as an exact copy
      const sc = NX3D.scenes.find((x) => x && x.ready && host.contains(x.host) && x.spec);
      if (!sc) { NX3D.queued = list; liveSeen = Math.max(0, liveSeen - fresh.length); return; }
      const s = sc.spec;
      v = await mountLive(host, { ...s, height: s.height }, { parts: s.parts || [], rootPos: sc.root ? sc.root.position.toArray() : [0, 0, 0], camera: { pos: sc.camera.position.toArray(), target: sc.controls.target.toArray() } });
      if (!v || !v.feed) return;
      // the scene underneath stays put but hidden; the overlay starts as an exact copy
      Array.from(host.children).forEach((c) => { if (c !== v.layer) c.style.visibility = "hidden"; });
      v.replaces = sc;
    }
    v.feed(fresh);
  };
  NX3D._chain = (NX3D._chain || Promise.resolve()).then(run).catch(() => {});
}
window.addEventListener("message", (e) => { const d = e && e.data; if (e.source === window.parent && d && typeof d === "object" && d.nxScene && Array.isArray(d.nxScene.ops)) liveDeliver(d.nxScene.ops); });

async function mount(host) {
  let spec;
  try { spec = JSON.parse(host.getAttribute("data-spec") || "{}"); } catch (e) { return fail(host, "Invalid 3D spec", []); }
  if (spec && spec.live === true && !(Array.isArray(spec.parts) && spec.parts.length) && !spec.asset) {
    const v = await mountLive(host, spec, null);
    if (NX3D.queued) { const q = NX3D.queued; NX3D.queued = null; liveSeen = 0; liveDeliver(q); }
    return v;
  }
  const r = await mountStatic(host);
  // steps that arrived before this scene was ready (an edit sent while it was loading) are delivered now
  if (NX3D.queued) { const q = NX3D.queued; NX3D.queued = null; liveSeen = 0; liveDeliver(q); }
  return r;
}

// Fill mode (the host's expanded view): a lone scene takes the frame's full height, and follows resizes.
let fillMode = false;
function applyFill() {
  if (!fillMode) return;
  const hosts = document.querySelectorAll(".nx3d[data-nx3d]");
  if (hosts.length !== 1) return;
  const h = hosts[0], stage = h.querySelector(".nx3d-stage");
  if (!stage) return;
  const other = Math.ceil(document.body.getBoundingClientRect().height) - stage.offsetHeight;
  if (!h.dataset.restHeight) h.dataset.restHeight = h.style.getPropertyValue("--nx3d-h");
  h.style.setProperty("--nx3d-h", Math.max(260, window.innerHeight - other - 4) + "px");
}
NX3D.fill = applyFill;
window.addEventListener("message", (e) => {
  if (e.source !== window.parent || typeof e.data?.nxFill !== "boolean") return;
  fillMode = e.data.nxFill;
  if (fillMode) { applyFill(); setTimeout(applyFill, 120); }
  else for (const h of document.querySelectorAll(".nx3d[data-rest-height]")) h.style.setProperty("--nx3d-h", h.dataset.restHeight);
});
window.addEventListener("resize", () => applyFill());
document.addEventListener("nx3d-ready", () => setTimeout(applyFill, 30), true);

NX3D.mount = mount;
document.querySelectorAll("[data-nx3d]").forEach((h) => { if (!h.hasAttribute("data-nx3d-ready")) mount(h); });
