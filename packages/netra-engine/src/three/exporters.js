/**
 * File writers for headless meshes, from the format specifications (no libraries): glTF 2.0 binary (GLB, PBR materials),
 * 3MF (ZIP container written here, stored entries with CRC-32), STL (binary and ASCII), OBJ + MTL, PLY (binary, vertex
 * colours), STEP AP214 faceted B-rep, and an SVG technical drawing (three orthographic views with dimensions).
 *
 * Input meshes are { id, p, i, color?, material? } (flat arrays) or { id, vertices, faces, ... } (triples).
 * Options shared by all: `scale` (default 1). 3MF and STEP: `unit` (default "millimeter") and `zUp` (default true: +Y up
 * scenes are turned so +Z is up, the manufacturing convention).
 */
import { creaseArrays } from "./csg.js";

export const MATERIAL_PRESETS = {
  white: { c: 0xf2f4f8, m: 0, r: 0.4 }, dark: { c: 0x3a4152, m: 0.2, r: 0.5 }, red: { c: 0xe5484d, m: 0, r: 0.38 }, orange: { c: 0xff8a3d, m: 0, r: 0.4 },
  yellow: { c: 0xffd23f, m: 0, r: 0.4 }, green: { c: 0x30c48d, m: 0, r: 0.42 }, teal: { c: 0x22b8cf, m: 0, r: 0.4 }, blue: { c: 0x4c8dff, m: 0, r: 0.36 },
  purple: { c: 0x8b5cf6, m: 0, r: 0.38 }, pink: { c: 0xec4899, m: 0, r: 0.4 }, metal: { c: 0xd5dcea, m: 1, r: 0.3 }, chrome: { c: 0xf4f6fb, m: 1, r: 0.06 },
  steel: { c: 0xaeb6c4, m: 1, r: 0.28 }, gold: { c: 0xffc857, m: 1, r: 0.2 }, copper: { c: 0xd98a5a, m: 1, r: 0.24 }, aluminium: { c: 0xd9dde5, m: 1, r: 0.38 },
  plastic: { c: 0xdfe6f5, m: 0, r: 0.28 }, "plastic-matte": { c: 0xdfe6f5, m: 0, r: 0.62 }, rubber: { c: 0x1d2027, m: 0, r: 0.95 }, ceramic: { c: 0xf4f1ea, m: 0, r: 0.16 },
  wood: { c: 0x9a6a3b, m: 0, r: 0.72 }, water: { c: 0x5aa9ff, m: 0, r: 0.02, o: 0.55 }, glass: { c: 0x9ad7ff, m: 0, r: 0.04, o: 0.32 }, ice: { c: 0xcfeaff, m: 0, r: 0.12, o: 0.7 },
  rubber2: { c: 0x2a2d35, m: 0, r: 0.9 }, emissive: { c: 0xffffff, m: 0, r: 0.6, e: 1.4 },
};
const THEME = { primary: 0xd97757, accent: 0x6a9bcc };

const hexOf = (c, d) => {
  if (typeof c === "number") return c & 0xffffff;
  if (typeof c === "string") {
    if (THEME[c] !== undefined) return THEME[c];
    if (MATERIAL_PRESETS[c]) return MATERIAL_PRESETS[c].c;
    const m = /^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(c.trim());
    if (m) { const h = m[1].length === 3 ? m[1].split("").map((x) => x + x).join("") : m[1]; return parseInt(h, 16); }
  }
  return d;
};
/** The PBR material of a part: preset (or custom definition) with the part's colour on top. */
export function pbrOf(part, materials = {}) {
  const custom = materials && Object.prototype.hasOwnProperty.call(materials, part.material) ? materials[part.material] : null;
  const pre = custom ? { c: hexOf(custom.color, 0xcccccc), m: +custom.metalness || 0, r: custom.roughness === undefined ? 0.5 : +custom.roughness, o: custom.opacity, e: custom.emissive } : MATERIAL_PRESETS[part.material] || MATERIAL_PRESETS.white;
  const hex = part.color !== undefined ? hexOf(part.color, pre.c) : pre.c;
  return { name: String(part.material || (part.color ? "color-" + hex.toString(16).padStart(6, "0") : "white")), hex, metallic: Math.min(1, Math.max(0, pre.m || 0)), roughness: Math.min(1, Math.max(0.02, pre.r === undefined ? 0.5 : pre.r)), opacity: pre.o === undefined ? 1 : Math.min(1, Math.max(0.05, pre.o)), emissive: pre.e ? Math.min(4, pre.e) : 0 };
}
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const rgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

/** Flat { id, p, i } from either mesh form, with scale and an optional Y-up -> Z-up turn. */
function flat(m, opts = {}) {
  const s = opts.scale ?? 1, zUp = !!opts.zUp;
  let p, i;
  if (m.p && m.i) { p = m.p; i = m.i; } else { p = []; for (const v of m.vertices || []) p.push(v[0], v[1], v[2]); i = []; for (const f of m.faces || []) i.push(f[0], f[1], f[2]); }
  const q = new Array(p.length);
  for (let k = 0; k < p.length; k += 3) { const x = p[k] * s, y = p[k + 1] * s, z = p[k + 2] * s; if (zUp) { q[k] = x; q[k + 1] = -z; q[k + 2] = y; } else { q[k] = x; q[k + 1] = y; q[k + 2] = z; } }
  return { id: String(m.id || "part"), p: q, i: i.slice(), color: m.color, material: m.material };
}
const fmt = (v) => { const r = Math.abs(v) < 1e-12 ? 0 : v; return Number.isInteger(r) ? String(r) : r.toPrecision(9).replace(/\.?0+(e|$)/, "$1"); };
const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);
const enc = (s) => new TextEncoder().encode(s);
function concat(chunks) { const n = chunks.reduce((s, c) => s + c.length, 0), out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; } return out; }

// ------------------------------------------------------------------ STL
export function writeSTLBinary(meshes, opts = {}) {
  const ms = meshes.map((m) => flat(m, opts)), count = ms.reduce((n, m) => n + m.i.length / 3, 0);
  const raw = new Uint8Array(84 + 50 * count), dv = new DataView(raw.buffer);
  raw.set(enc("netra-engine binary STL".padEnd(80, " ")).subarray(0, 80));
  dv.setUint32(80, count, true);
  let at = 84;
  for (const m of ms) for (let t = 0; t < m.i.length; t += 3) {
    const a = 3 * m.i[t], b = 3 * m.i[t + 1], c = 3 * m.i[t + 2], P = m.p;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const v of [nx, ny, nz, P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2]]) { dv.setFloat32(at, v, true); at += 4; }
    at += 2;
  }
  return raw;
}
export function writeSTLAscii(meshes, opts = {}) {
  const out = [];
  for (const m of meshes.map((x) => flat(x, opts))) {
    const name = m.id.replace(/\s+/g, "_");
    out.push("solid " + name);
    for (let t = 0; t < m.i.length; t += 3) {
      const a = 3 * m.i[t], b = 3 * m.i[t + 1], c = 3 * m.i[t + 2], P = m.p;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1;
      out.push(`  facet normal ${fmt(nx / l)} ${fmt(ny / l)} ${fmt(nz / l)}`, "    outer loop");
      for (const k of [a, b, c]) out.push(`      vertex ${fmt(P[k])} ${fmt(P[k + 1])} ${fmt(P[k + 2])}`);
      out.push("    endloop", "  endfacet");
    }
    out.push("endsolid " + name);
  }
  return out.join("\n") + "\n";
}

// ------------------------------------------------------------------ OBJ + MTL
export function writeOBJWithMTL(meshes, opts = {}) {
  const mtlName = opts.mtlName || "scene.mtl", mats = new Map(), lines = ["# netra-engine", "mtllib " + mtlName];
  let offset = 1;
  for (const m of meshes) {
    const f = flat(m, opts), mat = pbrOf(m, opts.materials), key = mat.name + ":" + mat.hex.toString(16);
    if (!mats.has(key)) mats.set(key, { ...mat, id: (mat.name + "_" + mats.size).replace(/[^\w-]/g, "_") });
    lines.push("o " + f.id.replace(/\s+/g, "_"), "usemtl " + mats.get(key).id);
    for (let k = 0; k < f.p.length; k += 3) lines.push(`v ${fmt(f.p[k])} ${fmt(f.p[k + 1])} ${fmt(f.p[k + 2])}`);
    for (let t = 0; t < f.i.length; t += 3) lines.push(`f ${f.i[t] + offset} ${f.i[t + 1] + offset} ${f.i[t + 2] + offset}`);
    offset += f.p.length / 3;
  }
  const mtl = ["# netra-engine"];
  for (const m of mats.values()) {
    const [r, g, b] = rgb(m.hex).map((v) => fmt(v / 255));
    mtl.push("newmtl " + m.id, `Kd ${r} ${g} ${b}`, `Ka 0 0 0`, `Ks ${fmt(0.04 + 0.6 * m.metallic)} ${fmt(0.04 + 0.6 * m.metallic)} ${fmt(0.04 + 0.6 * m.metallic)}`, `Ns ${fmt(Math.round((1 - m.roughness) * 900 + 10))}`, `d ${fmt(m.opacity)}`, `Pr ${fmt(m.roughness)}`, `Pm ${fmt(m.metallic)}`, ...(m.emissive ? [`Ke ${r} ${g} ${b}`] : []), "illum 2", "");
  }
  return { obj: lines.join("\n") + "\n", mtl: mtl.join("\n") };
}

// ------------------------------------------------------------------ PLY (binary little-endian, per-vertex colour)
export function writePLY(meshes, opts = {}) {
  const ms = meshes.map((m) => ({ f: flat(m, opts), c: rgb(pbrOf(m, opts.materials).hex) }));
  const nv = ms.reduce((s, x) => s + x.f.p.length / 3, 0), nf = ms.reduce((s, x) => s + x.f.i.length / 3, 0);
  const head = enc(`ply\nformat binary_little_endian 1.0\ncomment netra-engine\nelement vertex ${nv}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face ${nf}\nproperty list uchar int vertex_indices\nend_header\n`);
  const body = new Uint8Array(nv * 15 + nf * 13), dv = new DataView(body.buffer);
  let at = 0, base = 0;
  for (const { f, c } of ms) for (let k = 0; k < f.p.length; k += 3) { dv.setFloat32(at, f.p[k], true); dv.setFloat32(at + 4, f.p[k + 1], true); dv.setFloat32(at + 8, f.p[k + 2], true); body[at + 12] = c[0]; body[at + 13] = c[1]; body[at + 14] = c[2]; at += 15; }
  for (const { f } of ms) { for (let t = 0; t < f.i.length; t += 3) { body[at] = 3; dv.setInt32(at + 1, f.i[t] + base, true); dv.setInt32(at + 5, f.i[t + 1] + base, true); dv.setInt32(at + 9, f.i[t + 2] + base, true); at += 13; } base += f.p.length / 3; }
  return concat([head, body]);
}

// ------------------------------------------------------------------ glTF 2.0 binary
/** Indexed geometry with crease-split normals: smooth across shallow angles, sharp at real edges. */
function shaded(m, angle) {
  const arr = creaseArrays(m, angle), key = new Map(), P = [], N = [], I = [];
  for (let k = 0; k < arr.positions.length / 3; k++) {
    const s = arr.positions[3 * k] + "," + arr.positions[3 * k + 1] + "," + arr.positions[3 * k + 2] + "|" + Math.round(arr.normals[3 * k] * 1e4) + "," + Math.round(arr.normals[3 * k + 1] * 1e4) + "," + Math.round(arr.normals[3 * k + 2] * 1e4);
    let id = key.get(s);
    if (id === undefined) { id = P.length / 3; key.set(s, id); P.push(arr.positions[3 * k], arr.positions[3 * k + 1], arr.positions[3 * k + 2]); N.push(arr.normals[3 * k], arr.normals[3 * k + 1], arr.normals[3 * k + 2]); }
    I.push(id);
  }
  return { P: new Float32Array(P), N: new Float32Array(N), I };
}
export function writeGLB(meshes, opts = {}) {
  const json = { asset: { version: "2.0", generator: "netra-engine" }, scene: 0, scenes: [{ name: opts.name || "scene", nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
  const chunks = [], matIdx = new Map();
  let offset = 0;
  const view = (typed, target) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength), pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); offset += pad; }
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target });
    chunks.push(bytes); offset += bytes.length;
    return json.bufferViews.length - 1;
  };
  for (const m of meshes) {
    const f = flat(m, opts);
    if (!f.i.length) continue;
    const g = shaded(f, opts.creaseAngle ?? 35), mat = pbrOf(m, opts.materials), mk = JSON.stringify(mat);
    if (!matIdx.has(mk)) {
      const [r, gg, b] = rgb(mat.hex).map((v) => srgbToLinear(v / 255));
      json.materials.push({ name: mat.name, pbrMetallicRoughness: { baseColorFactor: [r, gg, b, mat.opacity], metallicFactor: mat.metallic, roughnessFactor: mat.roughness }, ...(mat.opacity < 1 ? { alphaMode: "BLEND", doubleSided: true } : {}), ...(mat.emissive ? { emissiveFactor: [r, gg, b].map((v) => Math.min(1, v * mat.emissive)) } : {}) });
      matIdx.set(mk, json.materials.length - 1);
    }
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < g.P.length; k += 3) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], g.P[k + d]); hi[d] = Math.max(hi[d], g.P[k + d]); }
    const nV = g.P.length / 3, big = nV > 65535;
    const pv = view(g.P, 34962), nvw = view(g.N, 34962), iv = view(big ? new Uint32Array(g.I) : new Uint16Array(g.I), 34963);
    json.accessors.push({ bufferView: pv, componentType: 5126, count: nV, type: "VEC3", min: lo, max: hi });
    json.accessors.push({ bufferView: nvw, componentType: 5126, count: nV, type: "VEC3" });
    json.accessors.push({ bufferView: iv, componentType: big ? 5125 : 5123, count: g.I.length, type: "SCALAR" });
    const a0 = json.accessors.length - 3;
    json.meshes.push({ name: f.id, primitives: [{ attributes: { POSITION: a0, NORMAL: a0 + 1 }, indices: a0 + 2, material: matIdx.get(mk), mode: 4 }] });
    json.nodes.push({ name: f.id, mesh: json.meshes.length - 1 });
    json.scenes[0].nodes.push(json.nodes.length - 1);
  }
  const tail = (4 - (offset % 4)) % 4; if (tail) { chunks.push(new Uint8Array(tail)); offset += tail; }
  json.buffers.push({ byteLength: offset });
  let js = JSON.stringify(json); while (js.length % 4) js += " ";
  const jb = enc(js), total = 12 + 8 + jb.length + (offset ? 8 + offset : 0), head = new Uint8Array(20), dv = new DataView(head.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true); dv.setUint32(12, jb.length, true); dv.setUint32(16, 0x4e4f534a, true);
  const parts = [head, jb];
  if (offset) { const bh = new Uint8Array(8), bv = new DataView(bh.buffer); bv.setUint32(0, offset, true); bv.setUint32(4, 0x004e4942, true); parts.push(bh, ...chunks); }
  return concat(parts);
}

// ------------------------------------------------------------------ ZIP (stored) + 3MF
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes) { let c = 0xffffffff; for (let k = 0; k < bytes.length; k++) c = CRC[(c ^ bytes[k]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
/** A ZIP archive of stored (uncompressed) entries: [{ name, data: Uint8Array | string }]. */
export function zipStore(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  const dosTime = 0, dosDate = (2026 - 1980) << 9 | 1 << 5 | 1;
  for (const e of entries) {
    const name = enc(e.name), data = typeof e.data === "string" ? enc(e.data) : e.data, crc = crc32(data);
    const lh = new Uint8Array(30 + name.length), lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true); lv.setUint16(10, dosTime, true); lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true); lh.set(name, 30);
    const ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true); ch.set(name, 46);
    locals.push(lh, data); centrals.push(ch); offset += lh.length + data.length;
  }
  const cdSize = centrals.reduce((s, c) => s + c.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true); ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  return concat([...locals, ...centrals, end]);
}
export function write3MF(meshes, opts = {}) {
  const o = { zUp: true, ...opts }, ms = meshes.map((m) => ({ f: flat(m, o), mat: pbrOf(m, o.materials) })).filter((x) => x.f.i.length);
  // sit the model on the build plate
  if (o.toBed !== false && o.zUp) { let zmin = Infinity; for (const { f } of ms) for (let k = 2; k < f.p.length; k += 3) zmin = Math.min(zmin, f.p[k]); if (Number.isFinite(zmin)) for (const { f } of ms) for (let k = 2; k < f.p.length; k += 3) f.p[k] -= zmin; }
  const mats = [], mi = new Map();
  for (const { mat } of ms) { const k = mat.name + ":" + mat.hex; if (!mi.has(k)) { mi.set(k, mats.length); mats.push(mat); } }
  const out = ['<?xml version="1.0" encoding="UTF-8"?>', `<model unit="${xml(o.unit || "millimeter")}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">`, '<metadata name="Application">netra-engine</metadata>', "<resources>"];
  out.push('<basematerials id="1">' + mats.map((m) => `<base name="${xml(m.name)}" displaycolor="#${m.hex.toString(16).padStart(6, "0").toUpperCase()}${Math.round(m.opacity * 255).toString(16).padStart(2, "0").toUpperCase()}"/>`).join("") + "</basematerials>");
  ms.forEach(({ f, mat }, k) => {
    const v = [], t = [];
    for (let j = 0; j < f.p.length; j += 3) v.push(`<vertex x="${fmt(f.p[j])}" y="${fmt(f.p[j + 1])}" z="${fmt(f.p[j + 2])}"/>`);
    for (let j = 0; j < f.i.length; j += 3) t.push(`<triangle v1="${f.i[j]}" v2="${f.i[j + 1]}" v3="${f.i[j + 2]}"/>`);
    out.push(`<object id="${k + 2}" type="model" name="${xml(f.id)}" pid="1" pindex="${mi.get(mat.name + ":" + mat.hex)}"><mesh><vertices>${v.join("")}</vertices><triangles>${t.join("")}</triangles></mesh></object>`);
  });
  out.push("</resources>", "<build>" + ms.map((_, k) => `<item objectid="${k + 2}"/>`).join("") + "</build>", "</model>");
  return zipStore([
    { name: "[Content_Types].xml", data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>' },
    { name: "_rels/.rels", data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>' },
    { name: "3D/3dmodel.model", data: out.join("\n") },
  ]);
}

// ------------------------------------------------------------------ STEP AP214, faceted B-rep (one product per part)
const UNIT_PREFIX = { millimeter: ".MILLI.", centimeter: ".CENTI.", meter: "$", micron: ".MICRO." };
export function writeSTEP(meshes, opts = {}) {
  const o = { zUp: true, ...opts }, lines = [];
  let id = 0;
  const E = (s) => { lines.push(`#${++id}=${s};`); return id; };
  const str = (s) => "'" + String(s).replace(/'/g, "''").replace(/[^\x20-\x7e]/g, "_") + "'";
  const real = (v) => { const r = Math.abs(v) < 1e-15 ? 0 : v; const s = r.toPrecision(12).replace(/0+(e|$)/, "$1"); return s.includes(".") ? s.replace(/\.e/, ".0e").replace(/e/, "E") : s + "."; };
  const app = E("APPLICATION_CONTEXT('automotive design')");
  E(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,#${app})`);
  const pctx = E(`PRODUCT_CONTEXT('',#${app},'mechanical')`), dctx = E(`PRODUCT_DEFINITION_CONTEXT('part definition',#${app},'design')`);
  const lu = E(`(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(${UNIT_PREFIX[o.unit || "millimeter"] || ".MILLI."},.METRE.))`), au = E("(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))"), su = E("(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())");
  const unc = E(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),#${lu},'distance_accuracy_value','confusion accuracy')`);
  const ctx = E(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#${unc}))GLOBAL_UNIT_ASSIGNED_CONTEXT((#${lu},#${au},#${su}))REPRESENTATION_CONTEXT('Context3D','3D Context with UNIT and UNCERTAINTY'))`);
  const org = E("CARTESIAN_POINT('',(0.,0.,0.))"), zd = E("DIRECTION('',(0.,0.,1.))"), xd = E("DIRECTION('',(1.,0.,0.))"), ax = E(`AXIS2_PLACEMENT_3D('',#${org},#${zd},#${xd})`);
  for (const m of meshes) {
    const f = flat(m, o); if (!f.i.length) continue;
    const prod = E(`PRODUCT(${str(f.id)},${str(f.id)},'',(#${pctx}))`), pdf = E(`PRODUCT_DEFINITION_FORMATION('','',#${prod})`), pd = E(`PRODUCT_DEFINITION('design','',#${pdf},#${dctx})`), pds = E(`PRODUCT_DEFINITION_SHAPE('','',#${pd})`);
    const pts = []; for (let k = 0; k < f.p.length; k += 3) pts.push(E(`CARTESIAN_POINT('',(${real(f.p[k])},${real(f.p[k + 1])},${real(f.p[k + 2])}))`));
    const faces = [];
    for (let t = 0; t < f.i.length; t += 3) { const loop = E(`POLY_LOOP('',(#${pts[f.i[t]]},#${pts[f.i[t + 1]]},#${pts[f.i[t + 2]]}))`), bound = E(`FACE_OUTER_BOUND('',#${loop},.T.)`); faces.push(E(`FACE('',(#${bound}))`)); }
    const shell = E(`CLOSED_SHELL('',(${faces.map((x) => "#" + x).join(",")}))`), brep = E(`FACETED_BREP(${str(f.id)},#${shell})`);
    const rep = E(`FACETED_BREP_SHAPE_REPRESENTATION(${str(f.id)},(#${brep},#${ax}),#${ctx})`);
    E(`SHAPE_DEFINITION_REPRESENTATION(#${pds},#${rep})`);
  }
  const stamp = (o.date || "2026-01-01T00:00:00");
  return ["ISO-10303-21;", "HEADER;", "FILE_DESCRIPTION(('netra-engine faceted B-rep'),'2;1');", `FILE_NAME(${str(o.name || "scene.step")},'${stamp}',(''),(''),'netra-engine','netra-engine','');`, "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));", "ENDSEC;", "DATA;", ...lines, "ENDSEC;", "END-ISO-10303-21;", ""].join("\n");
}

// ------------------------------------------------------------------ SVG technical drawing
/** Three orthographic views (third-angle: top above front, right side beside it), feature and silhouette edges, overall dimensions. */
export function writeSVGDrawing(meshes, opts = {}) {
  const ms = meshes.map((m) => flat(m, { scale: opts.scale ?? 1 })), unit = opts.unitLabel || "u", title = opts.title || "Netra drawing";
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const m of ms) for (let k = 0; k < m.p.length; k += 3) for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], m.p[k + d]); hi[d] = Math.max(hi[d], m.p[k + d]); }
  if (!Number.isFinite(lo[0])) return '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>';
  const size = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]].map((v) => Math.max(v, 1e-9));
  // view: [horizontal axis, vertical axis, view direction (toward the viewer), horizontal sign]
  const views = { front: [0, 1, [0, 0, 1], 1], top: [0, 2, [0, 1, 0], 1], right: [2, 1, [1, 0, 0], -1] };
  const W = 1000, gap = 70, margin = 60, titleH = 56;
  const s = Math.min((W - 2 * margin - gap) / (size[0] + size[2]), (W * 0.72 - 2 * margin - gap - titleH) / (size[1] + size[2]));
  const H = Math.ceil(2 * margin + gap + titleH + s * (size[1] + size[2]));
  const origin = { front: [margin, margin + s * size[2] + gap], top: [margin, margin], right: [margin + s * size[0] + gap, margin + s * size[2] + gap] };
  const edgesOf = (m, dir) => {
    const n = m.i.length / 3, N = [], key = new Map(), out = [];
    for (let t = 0; t < n; t++) { const a = 3 * m.i[3 * t], b = 3 * m.i[3 * t + 1], c = 3 * m.i[3 * t + 2], P = m.p; const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]; const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...x) || 1; N.push([x[0] / l, x[1] / l, x[2] / l]); }
    const pk = (k) => m.p[3 * k] + "," + m.p[3 * k + 1] + "," + m.p[3 * k + 2];
    for (let t = 0; t < n; t++) for (let e = 0; e < 3; e++) { const u = m.i[3 * t + e], v = m.i[3 * t + ((e + 1) % 3)], ku = pk(u), kv = pk(v), k = ku < kv ? ku + "|" + kv : kv + "|" + ku; const r = key.get(k); if (r) r.t.push(t); else key.set(k, { u, v, t: [t] }); }
    const cosF = Math.cos((opts.featureAngle ?? 30) * Math.PI / 180);
    for (const { u, v, t } of key.values()) {
      const f = t.map((x) => N[x][0] * dir[0] + N[x][1] * dir[1] + N[x][2] * dir[2]);
      const front = f.some((x) => x > 1e-6);
      if (!front) continue;
      const sil = t.length !== 2 || (f[0] > 1e-6) !== (f[1] > 1e-6);
      const crease = t.length === 2 && N[t[0]][0] * N[t[1]][0] + N[t[0]][1] * N[t[1]][1] + N[t[0]][2] * N[t[1]][2] < cosF;
      if (sil || crease) out.push([u, v, sil]);
    }
    return out;
  };
  const svg = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">`,
    `<rect width="${W}" height="${H}" fill="#0b1220"/>`, `<g stroke="#1b2a44" stroke-width="1">`];
  for (let x = 0; x <= W; x += 20) svg.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}"/>`);
  for (let y = 0; y <= H; y += 20) svg.push(`<line x1="0" y1="${y}" x2="${W}" y2="${y}"/>`);
  svg.push("</g>");
  for (const [name, [h, v, dir, sign]] of Object.entries(views)) {
    const [ox, oy] = origin[name], wv = s * size[h], hv = s * size[v];
    const X = (q) => ox + (sign > 0 ? (q[h] - lo[h]) : (hi[h] - q[h])) * s, Y = (q) => oy + (name === "top" ? (q[v] - lo[v]) : (hi[v] - q[v])) * s;
    svg.push(`<g fill="none" stroke-linecap="round">`);
    for (const m of ms) for (const [a, b, sil] of edgesOf(m, dir)) { const A = [m.p[3 * a], m.p[3 * a + 1], m.p[3 * a + 2]], B = [m.p[3 * b], m.p[3 * b + 1], m.p[3 * b + 2]]; svg.push(`<line x1="${X(A).toFixed(2)}" y1="${Y(A).toFixed(2)}" x2="${X(B).toFixed(2)}" y2="${Y(B).toFixed(2)}" stroke="${sil ? "#e8f1ff" : "#7fa7d9"}" stroke-width="${sil ? 1.4 : 0.8}"/>`); }
    svg.push("</g>");
    const dim = (x1, y1, x2, y2, label, vertical) => {
      const tx = vertical ? x1 - 10 : (x1 + x2) / 2, ty = vertical ? (y1 + y2) / 2 : y1 - 8;
      svg.push(`<g stroke="#ffb86b" stroke-width="1" fill="#ffb86b"><line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`,
        vertical ? `<path d="M${x1} ${y1} l-4 9 h8 z M${x2} ${y2} l-4 -9 h8 z" stroke="none"/>` : `<path d="M${x1} ${y1} l9 -4 v8 z M${x2} ${y2} l-9 -4 v8 z" stroke="none"/>`,
        `<text x="${tx}" y="${ty}" font-size="12" stroke="none" text-anchor="middle"${vertical ? ` transform="rotate(-90 ${tx} ${ty})"` : ""}>${label}</text></g>`);
    };
    const axisName = ["X", "Y", "Z"];
    if (name !== "top") dim(ox, oy + hv + 22, ox + wv, oy + hv + 22, `${axisName[h]} ${fmtDim(size[h])} ${unit}`, false);
    else dim(ox, oy - 14, ox + wv, oy - 14, `${axisName[h]} ${fmtDim(size[h])} ${unit}`, false);
    if (name !== "right") dim(ox - 22, oy, ox - 22, oy + hv, `${axisName[v]} ${fmtDim(size[v])} ${unit}`, true);
    svg.push(`<text x="${ox}" y="${oy + hv + 44}" font-size="11" fill="#8fa3c4" letter-spacing="2">${name.toUpperCase()}</text>`);
  }
  svg.push(`<g><rect x="${W - 330}" y="${H - titleH - 14}" width="316" height="${titleH}" fill="#0f1a2e" stroke="#34507a"/>`,
    `<text x="${W - 316}" y="${H - titleH + 8}" font-size="14" fill="#e8f1ff">${xml(title)}</text>`,
    `<text x="${W - 316}" y="${H - 26}" font-size="11" fill="#8fa3c4">netra-engine · third-angle · ${xml(unit)} · ${ms.length} part${ms.length === 1 ? "" : "s"}</text></g>`, "</svg>");
  return svg.join("\n");
}
const fmtDim = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, "") || "0";
