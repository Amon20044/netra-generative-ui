---
name: text2three
description: Write, check and edit 3D scene specs for netra-engine from a text request, a researched topic or a reference image (parts, operations, anchors, motion, narrated steps). Use when asked to model, show or explain a physical object, mechanism, organism, place or mathematical surface in 3D with netra-engine, or to change an existing Netra scene.
---

# text2three

You write a small JSON scene spec. The engine builds and draws it the same way every time. You never write three.js code, and you never guess at field names: the installed engine tells you its own format and checks your work.

This skill needs only the `netra-engine` package (version 0.3 or later) installed in the project. Original work, inspired by the staged, quality-gated approach of [img2threejs](https://github.com/img2threejs/img2threejs) (Apache-2.0).

## 1. Load the format from the installed engine

Read the guide the engine gives models. It is generated from the engine's own tables, so it is never out of date:

```sh
node -e 'import("netra-engine/server").then((m) => console.log(m.buildScene3dRule()))'
```

It lists the ready-made assets, the build method, every part type and its size fields, materials, shaders, modifiers, operations, motion and the checks. If `buildScene3dRule` is missing, the package is older than 0.4: read `node_modules/netra-engine/docs/three.md` instead.

The engine's limits come from the package too, never from memory:

```js
import { MAX_PARTS, SCENE3D_ASSETS, SCENE3D_MATERIALS, SCENE3D_ANIMS } from "netra-engine/three";
```

## 2. Decide what to build

| You have | Do |
|---|---|
| Only text | Use what you know, and say what you assumed. Use a ready asset when one is the thing asked for. |
| A search tool | Run 1 to 3 searches (the topic, how it works, its parts). Write down parts, counts, arrangement (radial, linear, mirrored, stacked), proportions and real colours. Cite only what you read. |
| A reference image | Estimate, do not trace: silhouette into primitives, repeated features into operations, palette into materials, proportions into a height : width : depth table. No downloaded meshes or textures. |
| A formula | Use the math assets (`surface`, `curve`, `scatter` and the others the guide lists) with the formula and slider `vars`. |

Then list what a person must be able to see: every part that makes the thing recognisable, with its count. Each one needs a part, an operation or a material.

## 3. Build it, in this order

1. **Plan** the tree before the parts: the root, what hangs off what, what repeats, what is mirrored.
2. **Body first**, at its real size: one main mass, then what attaches to it.
3. **Attach by anchors** (`"at":"@body.top"`), `span` and `mate`, never by guessed numbers.
4. **Repeat with operations**: one blade and `radial`, one wheel and `mirror`, one rail post and `array`. Never type eight copies.
5. **Colour**: material names from the list, or `"color":"#rrggbb"`. Colour names like `"gold"` are not accepted as `color`.
6. **Motion** where it teaches something: the `rig` for machines that keep running, a `timeline` for a story that happens once, `anim` for a loose part.
7. **Explain** with 3 to 6 `steps`, each one or two spoken sentences, with a `focus` group.

Coordinates:

- Metres, y up, x right, z toward the viewer. Every angle is in degrees.
- By default a child's `pos` and `rot` are in its parent's frame, as in three.js.
- To write every position as a point in the scene, put `"space":"world"` at the top of the spec. When streaming, write it before `parts`.
- Anchors, `span`, `mate` and `axis` mean the same thing in both modes.

## 4. Check it with the engine, and fix until clean

```js
import { normalizeScene3D, normalizeScene3DReport, inspectScene } from "netra-engine/three";

const report = normalizeScene3DReport(spec);
const lost = report.repairs.filter((r) => r.kind === "lost");          // input the engine could not draw as written
const scene = normalizeScene3D(spec);
const issues = scene ? inspectScene(scene).issues.filter((i) => i.severity !== "info") : [];
// floating or detached parts, labels nothing can see, parts poking through walls, copies on top of each other, and more
```

Each message names the part and what to change. Fix the spec and check again. Stop when both lists are empty, or when what remains is intended and you can say why in one line. A `fixed` repair means the engine corrected the input exactly, such as clamping a value, and the message says what it used.

Over `MAX_PARTS` is an error, never a silent cut: use operations, or drop detail.

## 5. Change an existing scene

Do not rewrite a scene to change it. Send patches:

```js
import { applyScenePatch, describeScene } from "netra-engine/three";
console.log(describeScene(spec));   // every node, where it sits ("pos [..] in <parent>") and its world centre and size
const { spec: next, report } = applyScenePatch(spec, { op: "update", id: "door", set: { color: "#6b4a2b" } });
```

The contract:

- `update` sets fields. A `null` value removes a field.
- A new placement (`pos`, `at`, `span` or `mate`) replaces the old one. A new orientation (`rot`, `quat`, `axis`, `span` or `mate`) does the same.
- A part placed by `span` or `mate` is also turned by it. To turn it another way, give its placement too.
- `{"op":"scene","set":{"space":"world"}}` says the children's `pos` and `rot` written so far were scene positions.
- An added asset is placed with `"pos":[x,y,z]`. `at` is only for anchors on parts.
- A copy made by an operation is changed through that operation (`op.update` its count or spacing), or through the part it copies.
- A patch that would lose input is refused, and the error names the missing field or the operation to change.

For function-calling agents, `SCENE_TOOL_SCHEMAS` from `netra-engine/three` are ready-made tool definitions (`scene_read`, `scene_measure`, `scene_patch`). The `netra-mcp` command runs the same tools as an MCP server.

## 6. Output

One block, `<netra-ui title="..." use="scene3d">{spec}</netra-ui>`, plus two plain sentences on why it works the way it does. A reader may be on a screen reader, so the prose must carry the explanation on its own.

## Rules

- No three.js code, URLs, markup or scripts in the spec.
- Never invent a count you cannot justify. Write "about" in the prose instead.
- If sources disagree, use the most common answer and say so.
- More recipes: [references/ops-recipes.md](references/ops-recipes.md). Asset or parts, and brief to spec: [references/pipeline.md](references/pipeline.md). The done list: [references/quality-gates.md](references/quality-gates.md).
