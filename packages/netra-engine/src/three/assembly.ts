import { descendants } from "./hierarchy.js";
import { sceneGraph } from "./patch.js";
import { normalizeScene3D, type Scene3DPart, type Scene3DSpec } from "./spec.js";

export interface SceneAssembly {
  parts: Scene3DPart[];
  ops: Record<string, unknown>[];
  materials?: Scene3DSpec["materials"];
}

const materialName = (value: string) => value.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

/** Export a self-contained authored subtree, keeping selected roots in their source local frame. */
export function exportSceneAssembly(input: unknown, rootIds: string[]): SceneAssembly | null {
  const spec = normalizeScene3D(input);
  const graph = spec && sceneGraph(spec);
  if (!graph || !rootIds.length || rootIds.some((id) => !graph.parts.some((p) => p.id === id))) return null;
  const ids = new Set([...rootIds, ...descendants(graph.parts, rootIds).map((p) => p.id)]);
  const parts = graph.parts.filter((p) => ids.has(p.id)).map((p) => {
    const copy = { ...p };
    if (p.parent && !ids.has(p.parent)) delete copy.parent;
    return copy;
  });
  const reference = /@([\w-]+)(?:\.[\w-]+)?/g;
  if (parts.some((part) => [...JSON.stringify([part.at, part.span, part.pivotAt]).matchAll(reference)].some((match) => !ids.has(match[1]!)))) return null;
  const ops: SceneAssembly["ops"] = [];
  const members = (ref: unknown) => graph.parts.filter((p) => p.id === ref || p.group === ref);
  for (const op of graph.ops) {
    const targets = members(op.of);
    if (!targets.some((p) => ids.has(p.id))) continue;
    const operands = (op.with === undefined ? [] : Array.isArray(op.with) ? op.with : [op.with]).flatMap(members);
    if ([...targets, ...operands].some((p) => !ids.has(p.id))) return null;
    ops.push(op);
  }
  const names = new Set(parts.map((part) => part.material));
  for (const op of ops) {
    if (op.op === "set" && typeof op.material === "string") names.add(materialName(op.material));
  }
  const materials = Object.fromEntries(Object.entries(spec?.materials ?? {}).filter(([name]) => names.has(name)));
  return { parts, ops, ...(Object.keys(materials).length ? { materials } : {}) };
}

/** Prefix local IDs and references before merging into another document. */
export function prefixSceneAssembly(input: unknown, prefix: string, parent?: string): SceneAssembly | null {
  if (!/^[a-z0-9][a-z0-9-]{0,13}$/.test(prefix)) return null;
  const { parts, ops = [], materials } = (input ?? {}) as SceneAssembly;
  if (!Array.isArray(parts) || !parts.length || !Array.isArray(ops) || parts.length > 80 || ops.length > 30) return null;
  const ids = new Set(parts.map((part) => part?.id));
  if (ids.size !== parts.length || [...ids].some((id) => typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]*$/.test(id) || prefix.length + id.length + 1 > 40)) return null;
  const remap = (value: string) => `${prefix}-${value}`;
  const materialEntries = Object.entries(materials ?? {});
  if (materialEntries.some(([name]) => !name || materialName(name) !== name || remap(name).length > 40)) return null;
  const ref = (value: unknown): unknown => {
    if (typeof value === "string") return value.replace(/^(\@?)([\w-]+)(\.[\w-]+)?$/, (_, mark, id, anchor) => `${mark}${remap(id)}${anchor || ""}`);
    if (Array.isArray(value)) return value.map(ref);
    if (value && typeof value === "object" && "at" in value) return { ...value, at: ref(value.at) };
    return value;
  };
  if (parts.some((part) => part.parent && !ids.has(part.parent))) return null;
  const clone = JSON.parse(JSON.stringify(parts)) as Scene3DPart[];
  for (const part of clone) {
    part.id = remap(part.id);
    if (part.group) part.group = remap(part.group);
    if (part.material && materials && Object.hasOwn(materials, part.material)) part.material = remap(part.material);
    part.parent = part.parent ? remap(part.parent) : parent;
    if (part.at) part.at = ref(part.at) as typeof part.at;
    if (part.span) part.span = ref(part.span) as typeof part.span;
    if (part.pivotAt) part.pivotAt = ref(part.pivotAt) as typeof part.pivotAt;
  }
  const prefixedMaterials = Object.fromEntries(materialEntries.map(([name, def]) => [remap(name), def]));
  return { parts: clone, ...(Object.keys(prefixedMaterials).length ? { materials: prefixedMaterials } : {}), ops: ops.map((op) => ({
    ...op,
    ...(typeof op.of === "string" ? { of: remap(op.of) } : {}),
    ...(op.with !== undefined ? { with: [op.with].flat().map((id) => remap(String(id))) } : {}),
    ...(typeof op.group === "string" ? { group: remap(op.group) } : {}),
    ...(op.op === "set" && typeof op.material === "string" && materials && Object.hasOwn(materials, materialName(op.material))
      ? { material: remap(materialName(op.material)) } : {}),
  })) };
}
