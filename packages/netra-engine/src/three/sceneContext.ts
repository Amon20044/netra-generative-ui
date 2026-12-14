import { describeScene } from "./patch.js";
import { normalizeScene3D, type Scene3DSpec } from "./spec.js";

const OPEN = /\[3D scene id=([\w-]{1,40})(?: title="([^"]{0,80})")?\]\s*([\s\S]*?)\s*\[\/3D scene\]/g;
/** A scene mentioned by id only (its JSON travels separately, in `scenes`): `[3D scene id=... title="..."]` with no body. */
const MARK = /\[3D scene id=([\w-]{1,40})(?: title="([^"]{0,80})")?\](?!\s*\{)/g;

export interface KnownScene {
  id: string;
  title: string;
  spec: Scene3DSpec;
}

/** The scenes the conversation already contains (the client writes them into history as `[3D scene id=...]{json}[/3D scene]`). Latest wins. */
export function extractScenes(messages: Array<{ role?: string; content: unknown }>, provided?: Record<string, unknown>): KnownScene[] {
  const found = new Map<string, KnownScene>();
  const given = provided && typeof provided === "object" ? provided : {};
  let budget = 480_000; // bounded: a client cannot make the server normalise megabytes (scenes are stored by pointer, so this is roomy)
  for (const m of messages) {
    if (typeof m?.content !== "string") continue;
    for (const hit of m.content.matchAll(MARK)) {
      const id = hit[1]!, raw = (given as Record<string, unknown>)[id];
      if (raw === undefined) continue;
      let size = 0;
      try { size = JSON.stringify(raw).length; } catch { continue; }
      if ((budget -= size) < 0) break;
      const spec = normalizeScene3D(raw);
      if (spec) found.set(id, { id, title: hit[2] ?? spec.title ?? "3D scene", spec });
    }
    for (const hit of m.content.matchAll(OPEN)) {
      const id = hit[1]!;
      let json: unknown;
      try {
        json = JSON.parse(hit[3]!);
      } catch {
        continue;
      }
      const spec = normalizeScene3D(json);
      if (spec) found.set(id, { id, title: hit[2] ?? spec.title ?? "3D scene", spec });
    }
  }
  return [...found.values()].slice(-3);
}

/** What the model is told when scenes exist: how to read them and how to edit them with patches instead of rebuilding. */
export function sceneEditingContext(scenes: KnownScene[]): string {
  if (!scenes.length) return "";
  return `EDITABLE 3D SCENES (already on screen; you can change them in place, like a creator who can also edit and destroy)
To CHANGE one, emit <netra-ui title="..." use="scene3d" edit="SCENE_ID">[ ...patches ]</netra-ui>: the existing visual updates where it is (nothing new appears). To make a NEW scene, omit edit.
Patches (a JSON array, applied in order; each node is addressed by the id shown below):
- {"op":"add","part":{"id":"spoiler","type":"box","size":[0.9,0.05,0.3],"pos":[-2,1.1,0],"color":"#333"}}   create a node (use span / axis / "@id.anchor" exactly as when building)
- {"op":"add","asset":"person","pos":[1.2,0,0],"params":{"walk":true},"as":"rider"}   reuse a whole catalogue model inside THIS scene (ids get the prefix "rider-"): person, car, house, tree, chair, robot, airplane, bicycle, heart, brain... Prefer this over building a known thing again.
- {"op":"update","id":"wheel","set":{"color":"#111","size":[0.5,0.5,0.35]},"unset":["anim"]}  or "group":"wheels" for every node of a group; "move":[dx,dy,dz]; "scaleBy":1.2
- Set "pivotLocal" on a part to move its rotation pivot in geometry coordinates. For keyframed rotation about a part's authored axes, set "rotationSpace":"local" on a track targeting its ID.
- {"op":"delete","id":"roof"}  or "group":"windows" or "ids":[...]: destroys the node(s); ops that used them are cleaned up
- {"op":"reparent","id":"wheel","parent":"axle","preserve":"world"}  change the parent while keeping its scene pose (use "local" to preserve the offset).
- {"op":"reuse","source":"OTHER_SCENE_ID","ids":["hub"],"as":"spare","parent":"frame"}  copy the selected authored subtree from another scene in this chat; the prefix keeps its IDs separate. Omit parent for a new root.
- {"op":"duplicate","id":"table","as":"table-2","offset":[0,0,2]}  copies the WHOLE object (its children too, new ids) moved by a world offset; or "to":"@shelf.top" (place it at an anchor of another part), "mirror":"z" (an exact mirror image), "deep":false (only that part)
- {"op":"move","id":"lamp","by":[0,0.5,0]}  moves an object and everything on it by a world offset; "to":"@desk.top" moves it to an anchor; with "parent":"shelf" it is cut from where it was and pasted under another part
- {"op":"modifier.add","id":"body","mod":{"mod":"shell","t":0.05}}  | "modifier.update" (index, set) | "modifier.remove" (index or mod)   modifiers: round, shell, twist, bend, taper, displace, mirror, repeat, polar, offset
- {"op":"edit.add","id":"blade","step":{"op":"bevel","edges":{"between":["top","front"]},"width":0.04,"segments":2}}  polygon-mesh edits on a box/cylinder: steps loopcut{axis,at,count} | bevel{edges,width,segments} | subdivide{levels,crease,sharpness} | extrude{faces,distance,scale} | inset{faces,amount}; edges are addressed by face NAMES (top, bottom, front, back, left, right, side, "bevel:a|b"): {"between":["top","front"]}, {"tag":"top"}, {"angle":40}, {"all":true}; faces by {"tag":"top"} or {"normal":"+y"}. Also "edit.update" (index, set) | "edit.remove" (index or kind)
- {"op":"op.update","of":"blade","kind":"radial","set":{"count":5}}  | "op.add" (opdef) | "op.remove" (index or of)   ops: radial, ring, array, grid, mirror, union, subtract, intersect, smooth-union
- {"op":"scene","set":{"title":"...","view":"front","labels":"all","look":"realistic"}}   | {"op":"params","set":{...}} for engine-built assets (pendulum, collision...)
- {"op":"scene","set":{"space":"world"}}   the children's "pos" and "rot" written so far were scene positions, not offsets from their parents: read them that way once (fixes children that float away from their parents)
Read the established IDs and the hierarchy before planning. Apply the smallest coherent batch to the same scene. A failed operation rolls the batch back, so resend all required changes after reviewing the failure. Check part placement, clearances, axes, and the relation to nearby parts.
${scenes.map((s) => `--- scene id=${s.id} "${s.title}"\n${describeScene(s.spec, 2600)}`).join("\n")}`;
}
