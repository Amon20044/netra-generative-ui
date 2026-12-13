import type { Scene3DPart } from "./spec.js";
import { noteRepair } from "./repairs.js";

/** Paths group independently movable assemblies for inspection. Parent links carry transforms. */
export const ENTITY_PATH = /^[a-z][a-z0-9_-]{0,23}(?:\/[a-z][a-z0-9_-]{0,23}){0,3}$/;

export function entityPaths(parts: readonly Scene3DPart[]) {
  const paths = new Map<string, string[]>();
  for (const part of parts) {
    if (!part.entity) continue;
    let path = "";
    for (const name of part.entity.split("/")) {
      path = path ? path + "/" + name : name;
      if (!paths.has(path)) paths.set(path, []);
      paths.get(path)!.push(part.id);
    }
  }
  return paths;
}

/** Run on composed coordinates so severing an invalid attachment preserves the world pose. */
export function resolveOwnership(parts: Scene3DPart[]): Scene3DPart[] {
  if (!parts.some(p => p.entity || p.role === "ground")) return parts;
  const byId = new Map(parts.map(p => [p.id, p]));
  const resolved = new Map<string, Scene3DPart>();
  const visit = (part: Scene3DPart): Scene3DPart => {
    const saved = resolved.get(part.id);
    if (saved) return saved;
    resolved.set(part.id, part);
    const parent = part.parent && byId.get(part.parent);
    if (!parent) return part;
    const owner = visit(parent);
    const result = {...part};
    if ((owner.entity && part.entity && owner.entity.split("/")[0] !== part.entity.split("/")[0])
        || (part.role === "ground" && owner.role !== "ground")) {
      delete result.parent;
      result.level = 0;
      noteRepair({ kind:"lost", id:part.id, message:"Attachment crosses an entity or ground boundary." });
    } else {
      if (owner.entity && !result.entity) result.entity = owner.entity;
      if (owner.role === "ground") result.role = "ground";
    }
    resolved.set(part.id, result);
    return result;
  };
  return parts.map(visit);
}
