/**
 * Scene CRUD: the agent as a creator that can also edit and destroy.
 *
 * A 3D scene is a graph: parts (nodes), the ops that expand and combine them (radial, mirror, subtract, smooth-union...),
 * and per-part modifiers (round, shell, twist, taper...). Anything that can be created can be read, updated and deleted, as plain
 * data, so an agent can work on its own output in a loop: READ (describeScene) -> PATCH (applyScenePatch) -> verify (the report) -> repeat.
 *
 *   add / duplicate                create a node
 *   reparent                       change parent and preserve the local or world pose
 *   update                         change fields of a node (set / unset)
 *   delete                         destroy a node, a group, or a list of ids; ops that referred to it are cleaned up
 *   modifier.add|update|remove     CRUD on a node's modifier stack
 *   op.add|update|remove           CRUD on the graph's ops (change a radial count, drop a mirror...)
 *   scene                          title, view, labels, formula, look, height...
 *   params                         parameters of an engine-built asset (pendulum length, collision masses...)
 *
 * Patches are pure and never throw: every patch yields a report line (ok / why not), the scene is always re-normalised, and a bad
 * patch changes nothing. The same function backs the `<netra-ui edit="...">` flow block and the exported agent tool schema.
 */
import { normalizeScene3D, normalizeScene3DReport, predictAsset, SCENE3D_ASSETS, type Scene3DPart, type Scene3DSpec } from "./spec.js";
import { RECIPES } from "./recipes.js";
import { descendants, MAX_DEPTH } from "./hierarchy.js";
import { prefixSceneAssembly } from "./assembly.js";
import { qMul, rotateVec } from "./ops.js";
import { measureParts, worldFrames, type PartMeasure } from "./anchors.js";

export type ScenePatch = Record<string, unknown> & { op: string };

export interface PatchReport {
  index: number;
  op: string;
  ok: boolean;
  message: string;
}

export interface PatchResult {
  /** The edited, normalised scene; null when nothing is left to draw (the visual should be removed). */
  spec: Scene3DSpec | null;
  report: PatchReport[];
  /** True when at least one patch applied. */
  changed: boolean;
  /** The ids the patches could not find (for a targeted retry). */
  missing: string[];
}

type Graph = { parts: Scene3DPart[]; ops: Array<Record<string, unknown>> };

const SCENE_KEYS = ["title", "view", "height", "labels", "formula", "look", "quality", "always", "autoRotate", "floor", "renderer", "camera", "timeline", "drivers", "steps", "environment", "rig"] as const;
const slug = (v: unknown): string => String(v ?? "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The editable graph of a scene: its authored graph, or its parts (no ops), or a baked recipe asset. Null for engine-built assets. */
export function sceneGraph(spec: Scene3DSpec): Graph | null {
  const compact = (p: Scene3DPart) => {
    if (p.generator) { delete p.vertices; delete p.faces; }
    return p;
  };
  if (spec.graph) {
    const graph = clone(spec.graph) as Graph;
    graph.parts.forEach(compact);
    return graph;
  }
  if (spec.parts?.length) {
    const parts = clone(spec.parts).map(compact);
    const frames = worldFrames(parts, new Set(), true);
    for (const part of parts) {
      delete part.level;
      const parent = part.parent && frames.get(part.parent), world = frames.get(part.id);
      if (!parent || !world) continue;
      const [x, y, z, w] = parent.quat, inverse: [number, number, number, number] = [-x, -y, -z, w];
      const toLocal = (pos: number[]) => rotateVec(inverse, [pos[0]! - parent.pos[0], pos[1]! - parent.pos[1], pos[2]! - parent.pos[2]]);
      part.pos = toLocal(world.pos);
      part.quat = qMul(inverse, world.quat);
      delete part.rot;
      if (part.anim?.inherited) delete part.anim;
      else if (part.anim?.pivot) part.anim.pivot = toLocal(part.anim.pivot);
    }
    return { parts, ops: [] };
  }
  if (spec.asset && RECIPES[spec.asset]) {
    const r = RECIPES[spec.asset]!(spec.params ?? {});
    return { parts: clone(r.parts as unknown as Scene3DPart[]), ops: clone((r.ops ?? []) as Array<Record<string, unknown>>) };
  }
  return null;
}

/** The fields that place a part, and the fields that turn it (span and mate do both). A part has one of each. */
const PLACEMENT: ReadonlySet<string> = new Set(["pos", "at", "span", "mate"]);
const ORIENTATION: ReadonlySet<string> = new Set(["rot", "quat", "axis", "span", "mate"]);

/** Why a patch found no node: the field it is missing, or the op that makes the copies it named. */
function missingNode(g: Graph, p: ScenePatch, spec: Scene3DSpec | null): string {
  const asked = [p.id, ...(Array.isArray(p.ids) ? p.ids : [])].filter((x) => x !== undefined && x !== null && x !== "").map(slug);
  if (!asked.length && p.group === undefined) return `name the node with "id" (or "ids":[...], or "group")${p.of !== undefined ? `; "of" is for op.* patches` : ""}`;
  const placed = new Set((spec?.parts ?? []).map((x) => x.id));
  // a copy made by an op exists in the scene but not in the graph: it is changed through the op that makes it
  const made = asked.filter((id) => placed.has(id) && !g.parts.some((x) => x.id === id));
  if (made.length) {
    const ops = g.ops.map((o, k) => ({ k, o })).filter(({ o }) => made.some((id) => typeof o.of === "string" && id.startsWith(`${slug(o.of)}-`)));
    return `${made.slice(0, 4).map((id) => `"${id}"`).join(", ")}${made.length > 4 ? ` and ${made.length - 4} more` : ""} ${made.length === 1 ? "is a copy" : "are copies"} made by ${ops.length ? ops.map(({ k, o }) => `op #${k} (${String(o.op)} of "${String(o.of)}")`).join(", ") : "an op"}: change the op ("op.update" its count or spacing, or "op.remove" it), or "update" the part it copies`;
  }
  const what = asked.length ? asked.map((id) => `"${id}"`).join(", ") : `group "${slug(p.group)}"`;
  return `no node ${what} (ids: ${g.parts.slice(0, 30).map((x) => x.id).join(", ")}${g.parts.length > 30 ? ", ..." : ""})`;
}

const selectIds = (g: Graph, p: ScenePatch): string[] => {
  const ids = new Set<string>();
  const want = [p.id, ...(Array.isArray(p.ids) ? p.ids : [])].filter((x) => x !== undefined).map(slug);
  const group = p.group !== undefined ? slug(p.group) : "";
  for (const part of g.parts) if (want.includes(part.id) || (group && (part.group ?? part.id) === group)) ids.add(part.id);
  return [...ids];
};

/** Validate the proposed parent chain before mutating the document. */
function parentProblem(parts: Scene3DPart[], id: string, parent: string, next: Scene3DPart): string | undefined {
  const byId = new Map(parts.map((part) => [part.id, part]));
  const visited = new Set([id]);
  let current = parent, depth = 0;
  while (current) {
    if (visited.has(current)) return "parent change would create a cycle";
    const node = byId.get(current);
    if (!node) return `no parent "${current}"`;
    visited.add(current);
    current = node.parent ?? "";
    if (++depth > MAX_DEPTH) return `hierarchy exceeds depth ${MAX_DEPTH}`;
  }
  const proposed = parts.map((part) => part.id === id ? next : part);
  for (const child of descendants(proposed, [id])) {
    let depth = 0, node: Scene3DPart | undefined = child;
    while (node?.parent && ++depth <= MAX_DEPTH) node = node.parent === id ? next : byId.get(node.parent);
    if (depth > MAX_DEPTH) return `hierarchy exceeds depth ${MAX_DEPTH}`;
  }
}

/** Remove references to deleted ids from ops: a deleted operand drops out of `with`; an op whose base is gone is removed. */
function cleanOps(ops: Array<Record<string, unknown>>, gone: Set<string>, parts: Scene3DPart[]): Array<Record<string, unknown>> {
  const live = new Set(parts.flatMap((p) => [p.id, p.group ?? p.id]));
  return ops
    .map((o) => {
      if (o.with !== undefined) {
        const w = (Array.isArray(o.with) ? o.with : [o.with]).filter((x) => !gone.has(slug(x)) && live.has(slug(x)));
        return { ...o, with: w };
      }
      return o;
    })
    .filter((o) => {
      if (o.op === "add") return true;
      const target = slug(o.of);
      if (target && gone.has(target) && !live.has(target)) return false;
      if (/^(union|subtract|intersect|smooth-union|smooth-subtract|smooth-intersect|blend|blob)$/.test(String(o.op)) && Array.isArray(o.with) && !o.with.length) return false;
      return true;
    });
}

/** Apply patches to a scene. See the module comment. */
export function applyScenePatch(input: unknown, patches: unknown): PatchResult {
  const base = normalizeScene3D(input);
  const report: PatchReport[] = [];
  const missing: string[] = [];
  const payload = patches && typeof patches === "object" && "patches" in patches ? patches.patches : patches;
  const list = Array.isArray(payload) ? payload : payload && typeof payload === "object" ? [payload] : [];
  if (!base) return { spec: null, report: [{ index: 0, op: "-", ok: false, message: "there is no scene to edit" }], changed: false, missing };

  let scene: Record<string, unknown> = clone(base) as unknown as Record<string, unknown>;
  let graph = sceneGraph(base);
  let params = { ...(base.params ?? {}) } as Record<string, unknown>;
  const asset = base.asset;
  let changed = false;

  const fail = (i: number, op: string, message: string, id?: string) => { report.push({ index: i, op, ok: false, message }); if (id) missing.push(id); };
  const ok = (i: number, op: string, message: string) => { report.push({ index: i, op, ok: true, message }); changed = true; };

  if (list.length > 60) {
    fail(60, "-", "the transaction exceeds the limit of 60 patches");
    return { spec: base, report, changed: false, missing };
  }
  list.forEach((raw, i) => {
    if (!raw || typeof raw !== "object") return fail(i, "?", "a patch must be an object");
    const p = raw as ScenePatch;
    if (typeof p.op !== "string") return fail(i, "?", `"op" must be the patch name as a string (${p.op && typeof p.op === "object" ? 'an op definition goes in "opdef": {"op":"op.add","opdef":{...}}' : "for example \"update\""})`);
    const op = p.op;
    try {
      if (op === "scene") {
        const set = (p.set && typeof p.set === "object" ? p.set : {}) as Record<string, unknown>;
        if (set.space !== undefined) {
          // The author declares that the numbers written so far are scene positions: they are read that way once and stored
          // parent-local, as a new scene with "space":"world" is. Nothing is guessed: without this patch a child's pos is an offset.
          if (set.space !== "world") return fail(i, op, `a stored scene is always read parent-local (a child's "pos" is an offset in its parent's frame); "space":"world" declares that the numbers written so far are scene positions`);
          if (!graph?.parts.some((x) => x.parent)) return fail(i, op, `no part has a parent, so every "pos" is a scene position already`);
          const re = normalizeScene3D({ parts: graph.parts, ops: graph.ops, space: "world" });
          if (!re?.graph) return fail(i, op, "the parts could not be read as scene positions");
          graph = re.graph as Graph;
          changed = true;
        }
        const keys = Object.keys(set).filter((k) => (SCENE_KEYS as readonly string[]).includes(k));
        if (set.space !== undefined && !keys.length) return ok(i, op, `scene: every part's "pos" and "rot" were read as scene positions and stored parent-local`);
        if (!keys.length) return fail(i, op, `nothing to set (allowed: space, ${SCENE_KEYS.join(", ")})`);
        for (const k of keys) scene[k] = set[k];
        for (const k of Array.isArray(p.unset) ? p.unset : []) if ((SCENE_KEYS as readonly string[]).includes(String(k))) delete scene[String(k)];
        return ok(i, op, `scene: ${keys.join(", ")}`);
      }
      if (op === "params") {
        if (!asset) return fail(i, op, "this scene is built from parts; edit the parts instead");
        const set = (p.set && typeof p.set === "object" ? p.set : {}) as Record<string, unknown>;
        if (!Object.keys(set).length) return fail(i, op, "nothing to set");
        params = { ...params, ...set };
        return ok(i, op, `params: ${Object.keys(set).join(", ")}`);
      }
      if (!graph) return fail(i, op, `the "${asset ?? "scene"}" asset is built by the engine, so it has no parts to edit: use {"op":"params","set":{...}} or {"op":"scene"}`);
      const g = graph;

      if (op === "add" && typeof p.asset === "string") {
        // Reuse a whole catalogue model inside this scene: its parts and ops, ids prefixed, every internal reference rewritten, moved to `pos`.
        const id = predictAsset(p.asset);
        const recipe = id ? RECIPES[id] : undefined;
        if (!recipe) return fail(i, op, `"${p.asset}" cannot be added as parts (part-built assets: ${Object.keys(RECIPES).join(", ")})`);
        const r = recipe((p.params && typeof p.params === "object" ? p.params : {}) as Record<string, unknown>);
        let prefix = slug(p.as ?? id) || id;
        for (let k = 2; g.parts.some((x) => x.id === prefix || x.id.startsWith(prefix + "-")); k++) prefix = `${slug(p.as ?? id) || id}${k}`;
        const ren = (v: string) => `${prefix}-${v}`;
        const refs = (v: unknown): unknown => {
          if (typeof v === "string") { const m = /^(@?)([a-z0-9][a-z0-9_-]*)(\..*)?$/.exec(v); return m ? `${m[1]}${ren(m[2]!)}${m[3] ?? ""}` : v; }
          if (v && typeof v === "object" && !Array.isArray(v) && typeof (v as { at?: unknown }).at === "string") return { ...(v as object), at: refs((v as { at: string }).at) };
          return v;
        };
        if (p.at !== undefined) return fail(i, op, `an asset is placed with "pos":[x,y,z] (a point in the scene); "at" is only for anchors on parts`);
        const off = Array.isArray(p.pos) && p.pos.length >= 3 ? (p.pos as number[]).map((x) => (Number.isFinite(x) ? x : 0)) : [0, 0, 0];
        const shift = (v: unknown) => (Array.isArray(v) && v.length >= 3 && v.every((x) => typeof x === "number") ? (v as number[]).map((x, k) => x + (off[k] ?? 0)) : v);
        const added = r.parts.map((raw) => {
          const q = { ...(raw as Record<string, unknown>) };
          q.id = ren(String(q.id));
          if (q.parent) q.parent = ren(String(q.parent));
          else { if (Array.isArray(q.pos)) q.pos = shift(q.pos); else if (q.pos === undefined && q.at === undefined && !q.span) q.pos = off; }
          if (q.group) q.group = ren(String(q.group)); else q.group = prefix;
          if (q.pos !== undefined && !Array.isArray(q.pos)) q.pos = refs(q.pos);
          if (q.at !== undefined) q.at = refs(q.at);
          if (Array.isArray(q.span)) q.span = q.span.map((e: unknown) => (Array.isArray(e) ? (q.parent ? e : shift(e)) : refs(e)));
          if (q.anim && typeof q.anim === "object") { const a = { ...(q.anim as Record<string, unknown>) }; if (a.pivot !== undefined) a.pivot = Array.isArray(a.pivot) ? (q.parent ? a.pivot : shift(a.pivot)) : refs(a.pivot); if (Array.isArray(a.from)) a.from = shift(a.from); if (Array.isArray(a.to)) a.to = shift(a.to); q.anim = a; }
          return q as unknown as Scene3DPart;
        });
        g.parts.push(...added);
        for (const o of r.ops ?? []) {
          const c = { ...(o as Record<string, unknown>) };
          if (c.of !== undefined) c.of = ren(String(c.of));
          if (c.with !== undefined) c.with = (Array.isArray(c.with) ? c.with : [c.with]).map((w) => ren(String(w)));
          if (Array.isArray(c.center)) c.center = shift(c.center);
          g.ops.push(c);
        }
        return ok(i, op, `added ${id} as ${prefix} (${added.length} parts)`);
      }
      if (op === "add") {
        const part = (p.part ?? p.node) as Record<string, unknown> | undefined;
        if (!part || typeof part !== "object") return fail(i, op, "add needs a `part` object");
        const id = slug(part.id) || `part-${g.parts.length + 1}`;
        if (g.parts.some((x) => x.id === id)) return fail(i, op, `a node "${id}" already exists (use update, or another id)`);
        if (part.parent && !g.parts.some((p) => p.id === slug(part.parent))) return fail(i, op, `no parent "${slug(part.parent)}"`);
        const proposed = { ...part, id, ...(part.parent ? { parent: slug(part.parent) } : {}) } as Scene3DPart;
        const invalid = parentProblem(g.parts, id, proposed.parent ?? "", proposed);
        if (invalid) return fail(i, op, invalid);
        const idx = typeof p.index === "number" ? Math.max(0, Math.min(g.parts.length, Math.round(p.index))) : g.parts.length;
        g.parts.splice(idx, 0, proposed);
        return ok(i, op, `created ${id}`);
      }
      if (op === "import") {
        const parent = p.parent === undefined ? undefined : slug(p.parent);
        if (parent && !g.parts.some((part) => part.id === parent)) return fail(i, op, `no parent "${parent}"`);
        const assembly = prefixSceneAssembly(p.assembly, slug(p.as), parent);
        if (!assembly || g.parts.length + assembly.parts.length > 160 || g.ops.length + assembly.ops.length > 40) return fail(i, op, "invalid assembly, prefix, or scene capacity exceeded");
        if (assembly.parts.some((part) => g.parts.some((other) => other.id === part.id))) return fail(i, op, "assembly IDs already exist; use a different prefix");
        const combined = [...g.parts, ...assembly.parts];
        for (const part of assembly.parts) {
          const invalid = parentProblem(combined, part.id, part.parent ?? "", part);
          if (invalid) return fail(i, op, invalid);
        }
        if (assembly.materials) {
          const existing = (scene.materials ?? {}) as NonNullable<Scene3DSpec["materials"]>;
          const names = Object.keys(assembly.materials);
          if (names.some((name) => Object.hasOwn(existing, name)) || Object.keys(existing).length + names.length > 12) {
            return fail(i, op, "assembly materials conflict or exceed scene capacity");
          }
          scene.materials = { ...existing, ...assembly.materials };
        }
        g.parts = combined;
        g.ops.push(...assembly.ops);
        return ok(i, op, `imported ${assembly.parts.length} authored parts as ${slug(p.as)}`);
      }
      if (op === "duplicate") {
        // copies the WHOLE object (its children and theirs, ids made unique, parents rewired), placed by a world offset ("offset"),
        // at an anchor on another part ("to":"@table.top" or {"at":"table.top","offset":[x,y,z]}), and/or mirrored ("mirror":"x|y|z")
        const src = g.parts.find((x) => x.id === slug(p.id));
        if (!src) return fail(i, op, `no node "${slug(p.id)}" to duplicate`, slug(p.id));
        const taken = new Set(g.parts.map((x) => x.id));
        const fresh = (base: string) => { let id = base, k = 1; while (taken.has(id)) id = `${base}-${++k}`; taken.add(id); return id; };
        const rootId = fresh(slug(p.as) || `${src.id}-copy`);
        const subtree = p.deep === false ? [] : descendants(g.parts, [src.id]);
        const map = new Map<string, string>([[src.id, rootId]]);
        for (const d of subtree) map.set(d.id, fresh(`${d.id}-${rootId}`.slice(0, 40)));
        const frames = worldFrames(g.parts, new Set(g.parts.filter((n) => n.at || n.span || n.pivotAt).map((n) => n.id)));
        const parentFrame = src.parent ? frames.get(src.parent) : undefined;
        const mirrorAxis = typeof p.mirror === "string" ? ({ x: 0, y: 1, z: 2 } as Record<string, number>)[p.mirror] : undefined;
        const copies = [src, ...subtree].map((n) => {
          const c = { ...clone(n), id: map.get(n.id)! } as Scene3DPart;
          if (n !== src && n.parent && map.has(n.parent)) c.parent = map.get(n.parent);
          delete (c as { label?: string }).label;
          return c;
        });
        const root = copies[0]!;
        Object.assign(root, (p.set && typeof p.set === "object" ? p.set : {}) as object);
        if (mirrorAxis !== undefined) {
          // an exact mirror image: the root's world position reflected, every rotation turned into M R M, every local scale flipped
          const f = frames.get(src.id);
          for (const c of copies) {
            const q = (c.quat && c.quat.length === 4 ? c.quat : undefined) as [number, number, number, number] | undefined;
            if (q) c.quat = [mirrorAxis === 0 ? q[0] : -q[0], mirrorAxis === 1 ? q[1] : -q[1], mirrorAxis === 2 ? q[2] : -q[2], q[3]];
            const sc = Array.isArray(c.scale) ? [...(c.scale as number[])] : typeof c.scale === "number" ? [c.scale, c.scale, c.scale] : [1, 1, 1];
            sc[mirrorAxis] = -(sc[mirrorAxis] ?? 1); c.scale = sc as [number, number, number];
            if (c !== root && Array.isArray(c.pos)) { const v = [...(c.pos as number[])]; v[mirrorAxis] = -v[mirrorAxis]!; c.pos = v as [number, number, number]; }
          }
          if (f && Array.isArray(root.pos) && !src.parent) { const v = [...(root.pos as number[])]; v[mirrorAxis] = -v[mirrorAxis]!; root.pos = v as [number, number, number]; }
        }
        if (p.to !== undefined) { root.pos = (typeof p.to === "string" ? p.to : p.to) as Scene3DPart["pos"]; delete root.at; }
        else if (Array.isArray(p.offset)) {
          // a world offset, turned into the frame the root's numbers live in (its parent's)
          const w = (p.offset as unknown[]).slice(0, 3).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : 0)) as [number, number, number];
          const local = parentFrame ? rotateVec([-parentFrame.quat[0], -parentFrame.quat[1], -parentFrame.quat[2], parentFrame.quat[3]], w) : w;
          const base = Array.isArray(root.pos) ? (root.pos as number[]) : [0, 0, 0];
          root.pos = [0, 1, 2].map((k) => Math.round((base[k]! + local[k]!) * 1e5) / 1e5) as [number, number, number];
        }
        if (!root.group || root.group === src.group) delete (root as { group?: string }).group;
        g.parts.push(...copies);
        return ok(i, op, `duplicated ${src.id}${subtree.length ? ` with ${subtree.length} part${subtree.length === 1 ? "" : "s"} under it` : ""} as ${rootId}`);
      }
      if (op === "move") {
        // moves a whole object (its children follow): by a world offset ("by"), to an anchor on another part ("to"), or cut and pasted
        // under another parent ("parent" + "to"); a part placed by an anchor is moved by shifting that anchor's world offset
        const id = slug(p.id), node = g.parts.find((x) => x.id === id);
        if (!node) return fail(i, op, `no node "${id}" to move`, id);
        const next = { ...node };
        if (p.parent !== undefined) {
          const parent = p.parent === null ? "" : slug(p.parent);
          if (parent) next.parent = parent; else delete next.parent;
          const invalid = parentProblem(g.parts, id, parent, next);
          if (invalid) return fail(i, op, invalid);
        }
        if (p.to !== undefined) { next.pos = p.to as Scene3DPart["pos"]; delete next.at; }
        else if (Array.isArray(p.by)) {
          const w = (p.by as unknown[]).slice(0, 3).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : 0)) as [number, number, number];
          const at = (typeof next.pos === "object" && next.pos && !Array.isArray(next.pos) ? next.pos : null) as { at?: string; offset?: number[] } | null;
          if (at && at.at) next.pos = { ...at, offset: [0, 1, 2].map((k) => (at.offset?.[k] ?? 0) + w[k]!) } as unknown as Scene3DPart["pos"];
          else {
            const frames = worldFrames(g.parts, new Set(g.parts.filter((n) => n.at || n.span || n.pivotAt).map((n) => n.id)));
            const pf = next.parent ? frames.get(next.parent) : undefined;
            const local = pf ? rotateVec([-pf.quat[0], -pf.quat[1], -pf.quat[2], pf.quat[3]], w) : w;
            const base = Array.isArray(next.pos) ? (next.pos as number[]) : [0, 0, 0];
            next.pos = [0, 1, 2].map((k) => Math.round((base[k]! + local[k]!) * 1e5) / 1e5) as [number, number, number];
          }
        } else if (p.parent === undefined) return fail(i, op, 'move needs "by":[x,y,z] (world), "to":"@part.anchor", or "parent"');
        g.parts = g.parts.map((part) => (part.id === id ? next : part));
        return ok(i, op, `moved ${id}${p.parent !== undefined ? ` under ${p.parent === null ? "the scene root" : slug(p.parent)}` : ""}`);
      }
      if (op === "reparent") {
        const id = slug(p.id), parent = p.parent === null ? "" : slug(p.parent);
        const node = g.parts.find((part) => part.id === id);
        if (!node) return fail(i, op, `no node "${id}"`, id);
        if (p.parent !== null && !parent) return fail(i, op, "reparent needs a parent id or null");
        if (p.preserve !== "world" && p.preserve !== "local") return fail(i, op, "preserve must be world or local");
        if (node.at || node.span || node.pivotAt || node.anim?.pivot) return fail(i, op, "reparent requires an explicit local pose and an unconstrained pivot");
        const next = { ...node };
        if (parent) next.parent = parent;
        else delete next.parent;
        const invalid = parentProblem(g.parts, id, parent, next);
        if (invalid) return fail(i, op, invalid);
        if (p.preserve === "world") {
          const frames = worldFrames(g.parts, new Set(g.parts.filter((n) => n.at || n.span || n.pivotAt).map((n) => n.id)));
          const source = frames.get(id), target = parent ? frames.get(parent) : undefined;
          if (!source || (parent && !target)) return fail(i, op, "resolve anchor-based poses before preserving world placement");
          const q = target?.quat ?? [0, 0, 0, 1];
          const inverse: [number, number, number, number] = [-q[0], -q[1], -q[2], q[3]];
          const offset = source.pos.map((v, j) => v - (target?.pos[j] ?? 0)) as [number, number, number];
          next.pos = rotateVec(inverse, offset);
          next.quat = qMul(inverse, source.quat);
          delete next.rot;
        }
        g.parts = g.parts.map((part) => part.id === id ? next : part);
        return ok(i, op, `reparented ${id} to ${parent || "scene root"} preserving ${p.preserve} pose`);
      }
      if (op === "update") {
        const ids = selectIds(g, p);
        if (!ids.length) return fail(i, op, missingNode(g, p, base), slug(p.id ?? p.group));
        const set = (p.set && typeof p.set === "object" ? p.set : {}) as Record<string, unknown>;
        const unset = (Array.isArray(p.unset) ? p.unset : []).map(String);
        if ("parent" in set || unset.includes("parent")) {
          const parent = unset.includes("parent") || set.parent === null ? "" : slug(set.parent);
          const proposed = g.parts.map((part) => ids.includes(part.id) ? { ...part, parent: parent || undefined } : part);
          for (const id of ids) {
            const invalid = parentProblem(proposed, id, parent, proposed.find((part) => part.id === id)!);
            if (invalid) return fail(i, op, invalid);
          }
        }
        if ("space" in set) return fail(i, op, `"space" belongs to the whole scene, not a part: a part's "pos" is in its parent's frame (each node shows "pos [..] in <parent>"). If the positions were written as scene positions, patch {"op":"scene","set":{"space":"world"}}; to shift a part in the scene, use "move" with "by"`);
        // what the update gives a value for (null removes the field, as in a JSON merge patch)
        const given = Object.entries(set).filter(([k, v]) => k !== "id" && v !== null && v !== undefined).map(([k]) => k);
        const placing = given.filter((k) => PLACEMENT.has(k)), turning = given.filter((k) => ORIENTATION.has(k));
        for (const part of g.parts) {
          if (!ids.includes(part.id)) continue;
          const rec = part as unknown as Record<string, unknown>;
          // one placement and one orientation per part: the field the update sets replaces the others of its kind
          if (placing.length) for (const k of PLACEMENT) if (!placing.includes(k)) delete rec[k];
          if (turning.length) for (const k of ORIENTATION) if (!turning.includes(k) && !(PLACEMENT.has(k) && rec[k] !== undefined && !placing.length)) delete rec[k];
          if (turning.length && !placing.length && turning.some((k) => !PLACEMENT.has(k)) && (rec.span !== undefined || rec.mate !== undefined)) {
            return fail(i, op, `${part.id} is placed and turned by "${rec.span !== undefined ? "span" : "mate"}": to turn it another way, give its placement too ("pos" or "at"), or update the ${rec.span !== undefined ? "span" : "mate"}`);
          }
          for (const [k, v] of Object.entries(set)) {
            if (k === "id") continue;
            if (v === null) { delete rec[k]; continue; }
            // a baked part (sdf or mesh) keeps its primitive in `base`: sizes edit the primitive
            if ((k === "size" || k === "bevel") && (part.type === "sdf" || part.type === "mesh") && part.base) (part.base as unknown as Record<string, unknown>)[k] = v;
            else rec[k] = v;
          }
          for (const k of unset) if (k !== "id" && k !== "type") delete rec[k];
          // moving a node by a delta is the most common edit: `{"move":[0,0.2,0]}`
          if (Array.isArray(p.move)) { const m = p.move as number[]; const pos = (part.pos ?? [0, 0, 0]) as number[]; part.pos = [pos[0]! + (m[0] ?? 0), pos[1]! + (m[1] ?? 0), pos[2]! + (m[2] ?? 0)]; }
          if (p.scaleBy !== undefined) { const f = Number(p.scaleBy); if (Number.isFinite(f) && f > 0) { part.size = (part.size ?? []).map((v) => v * f); } }
        }
        return ok(i, op, `updated ${ids.join(", ")}`);
      }
      if (op === "delete") {
        const ids = selectIds(g, p);
        if (!ids.length) return fail(i, op, missingNode(g, p, base), slug(p.id ?? p.group));
        const gone = new Set([...ids, ...descendants(g.parts, ids).map((d) => d.id)]);
        g.parts = g.parts.filter((x) => !gone.has(x.id));
        g.ops = cleanOps(g.ops, gone, g.parts);
        return ok(i, op, `deleted ${[...gone].join(", ")}`);
      }
      if (op.startsWith("modifier.") || op.startsWith("edit.")) {
        const isEdit = op.startsWith("edit.");
        const field = isEdit ? "edit" : "modifiers";
        const verb = op.split(".")[1];
        const part = g.parts.find((x) => x.id === slug(p.id));
        if (!part) return fail(i, op, missingNode(g, p, base), slug(p.id));
        const rec = part as unknown as Record<string, Array<Record<string, unknown>> | undefined>;
        const mods = Array.isArray(rec[field]) ? [...(rec[field] as Array<Record<string, unknown>>)] : [];
        const keyOf = (m: Record<string, unknown>) => (isEdit ? m.op : m.mod);
        const item = (isEdit ? (p.step ?? p.edit) : p.mod) as Record<string, unknown> | undefined;
        if (verb === "add") {
          if (!item || typeof item !== "object") return fail(i, op, isEdit ? "edit.add needs a `step` object like {\"op\":\"bevel\",\"edges\":{\"between\":[\"top\",\"front\"]},\"width\":0.05}" : "modifier.add needs a `mod` object like {\"mod\":\"shell\",\"t\":0.05}");
          const at = typeof p.at === "number" ? Math.max(0, Math.min(mods.length, Math.round(p.at))) : mods.length;
          mods.splice(at, 0, item);
        } else {
          const want = isEdit ? p.kind : p.mod;
          const idx = typeof p.index === "number" ? Math.round(p.index) : mods.findIndex((m) => keyOf(m) === want);
          if (idx < 0 || idx >= mods.length) return fail(i, op, `no such ${isEdit ? "edit" : "modifier"} on ${part.id} (it has ${mods.length})`);
          if (verb === "remove") mods.splice(idx, 1);
          else if (verb === "update") mods[idx] = { ...mods[idx], ...((p.set && typeof p.set === "object" ? p.set : {}) as object) };
          else return fail(i, op, `unknown ${field} patch`);
        }
        rec[field] = mods;
        if (!mods.length) delete rec[field];
        return ok(i, op, `${op} on ${part.id}`);
      }
      if (op.startsWith("op.")) {
        if (op === "op.add") {
          const def = (p.opdef ?? p.def) as Record<string, unknown> | undefined;
          if (!def || typeof def !== "object" || !def.op) return fail(i, op, "op.add needs an `opdef` like {\"op\":\"radial\",\"of\":\"blade\",\"count\":5,\"axis\":\"y\"}");
          g.ops.splice(typeof p.at === "number" ? Math.max(0, Math.min(g.ops.length, Math.round(p.at))) : g.ops.length, 0, def);
          return ok(i, op, `added ${String(def.op)}`);
        }
        const idx = typeof p.index === "number" ? Math.round(p.index) : g.ops.findIndex((o) => (p.of === undefined || slug(o.of) === slug(p.of)) && (p.kind === undefined || o.op === p.kind));
        if (idx < 0 || idx >= g.ops.length) return fail(i, op, `no such op (the graph has ${g.ops.length}); use "index" or "of"`);
        if (op === "op.remove") g.ops.splice(idx, 1);
        else if (op === "op.update") g.ops[idx] = { ...g.ops[idx], ...((p.set && typeof p.set === "object" ? p.set : {}) as object) };
        else return fail(i, op, "unknown op patch");
        return ok(i, op, `${op} #${idx}`);
      }
      return fail(i, op, `unknown patch "${op}" (add, duplicate, update, delete, reparent, modifier.add|update|remove, edit.add|update|remove, op.add|update|remove, scene, params)`);
    } catch (e) {
      fail(i, op, e instanceof Error ? e.message : "could not apply");
    }
  });

  if (!changed) return { spec: base, report, changed: false, missing };
  const next: Record<string, unknown> = { ...scene };
  delete next.parts; delete next.graph;
  // Graph nodes are already parent-local. Re-inferring the frame after a patch
  // can move an untouched subtree, especially when attaching an assembly.
  if (graph) { next.graph = graph; } else if (Array.isArray(scene.parts)) next.parts = scene.parts;
  if (asset) { next.asset = asset; next.params = params; }
  const { spec, repairs } = normalizeScene3DReport(next);
  const losses = repairs.filter((repair) => repair.kind === "lost");
  if (losses.length) {
    const old = new Set(normalizeScene3DReport(base).repairs.filter((repair) => repair.kind === "lost").map((repair) => repair.message));
    const newLosses = losses.filter((repair) => !old.has(repair.message));
    if (newLosses.length) {
      return { spec: base, report: newLosses.map((repair, index) => ({ index, op: "validate", ok: false, message: repair.message })), changed: false, missing };
    }
  }
  if (!spec && graph?.parts.length) {
    return { spec: base, report: [{ index: 0, op: "-", ok: false, message: "the patched graph could not be normalized" }], changed: false, missing };
  }
  return { spec, report, changed: true, missing };
}

/**
 * The scene as an agent reads it: a compact outline of every node, its group, shape, placement, material and modifiers, plus the ops.
 * This is what the model sees before it edits, so it can name real ids.
 */
export function describeScene(input: unknown, max = 3200): string {
  const spec = normalizeScene3D(input);
  if (!spec) return "(empty scene)";
  const lines: string[] = [`scene${spec.title ? ` "${spec.title}"` : ""}: view ${spec.view ?? "iso"}${spec.look === "realistic" ? ", realistic" : ", toon"}${spec.formula ? `, formula ${spec.formula}` : ""}`];
  if (spec.asset) lines.push(`asset ${spec.asset}${SCENE3D_ASSETS[spec.asset]?.recipe ? " (from parts)" : " (engine-built: edit params)"} params ${JSON.stringify(spec.params ?? {})}`);
  const g = sceneGraph(spec);
  const round = (v: number) => Math.round(v * 100) / 100;
  // Measurements of the placed parts (world space): what an agent needs to attach, align and animate precisely.
  const measured = new Map((spec.parts ? measureParts(spec.parts) : []).map((m) => [m.id, m] as const));
  const geom = (id: string): string => {
    const m = measured.get(id);
    if (!m) return "";
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const elongated = m.length > 0 && m.length > 1.6 * Math.min(...m.size.filter((v) => v > 0.002));
    return elongated ? `world len ${r2(m.length)} axis [${m.axis.map(r2)}] ${"\u2192"} start [${m.start.map(r2)}] end [${m.end.map(r2)}]` : `world centre [${m.center.map(r2)}]`;
  };
  // where a node is, as written: "pos" is in the parent's frame (the scene's when it has no parent); anchors, spans and mates as given
  const show = (v: unknown): string => (Array.isArray(v) && v.every((x) => typeof x === "number") ? `[${v.map(round)}]` : JSON.stringify(v));
  const placement = (rec: Record<string, unknown>): string[] => [
    rec.pos !== undefined ? `pos ${show(rec.pos)} in ${typeof rec.parent === "string" && rec.parent ? rec.parent : "scene"}` : typeof rec.parent === "string" && rec.parent ? `child of ${rec.parent}` : "",
    ...["at", "span", "mate", "rot", "axis", "quat"].map((k) => (rec[k] !== undefined ? `${k} ${show(rec[k])}` : "")),
  ];
  if (g) {
    lines.push(`nodes (${g.parts.length}; "pos" is in the parent's frame, "centre" and "start/end" are world):`);
    for (const p of g.parts.slice(0, 60)) {
      const bits = [`${p.id}`, p.entity ? `entity ${p.entity}` : "", p.role === "ground" ? "fixed ground" : "", p.group && p.group !== p.id ? `group ${p.group}` : "", p.generator?.kind ?? p.type, p.size?.length ? `size [${p.size.map(round)}]` : "", ...placement(p as unknown as Record<string, unknown>), p.material ?? "", p.color ?? "", p.label ? `"${p.label}"` : "", p.modifiers?.length ? `mods ${p.modifiers.map((m) => m.mod).join("+")}` : "", p.sdf ? "sdf" : "", p.anim ? `anim ${p.anim.type}` : "", geom(p.id)].filter(Boolean);
      lines.push(`- ${bits.join(" · ")}`);
    }
    if (g.ops.length) { lines.push(`ops (${g.ops.length}):`); g.ops.slice(0, 30).forEach((o, i) => lines.push(`- #${i} ${JSON.stringify(o)}`)); }
  }
  const out = lines.join("\n");
  return out.length > max ? `${out.slice(0, max)}\n… (truncated)` : out;
}

/** JSON Schema for the agent tools (function calling): hand these to any agent framework to give it scene CRUD. */
/** Exact world measurements of parts (all, or the given ids): centre, main axis, length, both ends and every anchor. */
export function measureScene(input: unknown, ids?: string[]): PartMeasure[] {
  const spec = normalizeScene3D(input);
  if (!spec?.parts) return [];
  const all = measureParts(spec.parts);
  return ids && ids.length ? all.filter((m) => ids.includes(m.id)) : all;
}

export const SCENE_TOOL_SCHEMAS = {
  scene_measure: {
    description: "Exact world measurements of parts: centre, main axis (unit vector), length along it, start and end points, size, and every anchor (center start end top bottom left right front back rim). Use it before attaching, aligning or animating; then refer to anchors as \"@id.end\" instead of computing coordinates.",
    parameters: { type: "object", properties: { ids: { type: "array", items: { type: "string" } } }, additionalProperties: false },
  },
  scene_read: { description: "Read the current 3D scene as an outline of nodes (ids, groups, shapes, placement, materials, modifiers) and ops. Call this before editing.", parameters: { type: "object", properties: {}, additionalProperties: false } },
  scene_patch: {
    description: "Create, update and delete nodes, modifiers and ops of the 3D scene. Returns a per-patch report; fix any failed patch and call again until all are ok.",
    parameters: {
      type: "object",
      properties: {
        patches: {
          type: "array",
          maxItems: 60,
          items: {
            type: "object",
            required: ["op"],
            properties: {
              op: { enum: ["add", "duplicate", "update", "delete", "move", "reparent", "import", "modifier.add", "modifier.update", "modifier.remove", "edit.add", "edit.update", "edit.remove", "op.add", "op.update", "op.remove", "scene", "params"] },
              id: { type: "string" }, ids: { type: "array", items: { type: "string" } }, group: { type: "string" },
              part: { type: "object" }, assembly: { type: "object" }, parent: { type: ["string", "null"] }, preserve: { enum: ["local", "world"] }, asset: { type: "string" }, as: { type: "string" }, params: { type: "object" }, set: { type: "object" }, unset: { type: "array", items: { type: "string" } }, move: { type: "array", items: { type: "number" } },
              by: {type:"array",items:{type:"number"},minItems:3,maxItems:3}, to: {type:"string"}, mod: { type: "object" }, step: { type: "object" }, kind: { type: "string" }, opdef: { type: "object" }, index: { type: "number" }, at: { description: "op.add / modifier.add: insert position (number)" }, pos: { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3, description: "add asset: where to place it [x,y,z] in the scene" },
            },
          },
        },
      },
      required: ["patches"],
    },
  },
} as const;


/**
 * Is a patch destructive? Compares the scene before and after: a part that lost more than half its size, a quarter of the parts gone,
 * or the parts' total size below 60% (moving a part is never counted: only sizes). Automatic review loops must never do this on their own
 * (it is how a heart becomes a pea). A caller applying an edit the user asked for passes `allow` = true. Returns the reasons, or [] when safe.
 */
export function destructiveChange(before: unknown, after: unknown, allow = false): string[] {
  if (allow) return [];
  const a = measureScene(before), b = measureScene(after);
  if (!a.length || !b.length) return [];
  const reasons: string[] = [];
  // Size, not extent: moving a stray part back into place shrinks the bounding box, which is a fix, not damage.
  const mass = (list: PartMeasure[]) => list.reduce((n, m) => n + Math.max(...m.size.map((v) => Math.abs(v))), 0);
  const ma = mass(a), mb = mass(b);
  if (ma > 0 && mb < ma * 0.6) reasons.push(`the model's parts shrank to ${Math.round((mb / ma) * 100)}% of their size`);
  const byId = new Map(b.map((m) => [m.id, m]));
  const big = (m: PartMeasure) => Math.max(...m.size.map((v) => Math.abs(v)));
  const shrunk = a.filter((m) => { const n = byId.get(m.id); return n && big(m) > 1e-6 && big(n) < big(m) * 0.5; }).map((m) => m.id);
  if (shrunk.length) reasons.push(`${shrunk.slice(0, 4).join(", ")} lost more than half ${shrunk.length === 1 ? "its" : "their"} size`);
  const lost = a.filter((m) => !byId.has(m.id)).length;
  if (a.length >= 4 && lost > a.length * 0.25) reasons.push(`${lost} of ${a.length} parts disappeared`);
  return reasons;
}
