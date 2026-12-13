# 3D scene reference

A scene is a small JSON document. The model writes it; a deterministic engine renders it with Three.js (WebGPU, automatic WebGL2 fallback) on a transparent background. Everything is validated and clamped by `normalizeScene3D` first, so the engine only ever sees a bounded, finite, repaired spec.

Render it from a flow answer:

```html
<netra-ui title="How a rocket works" use="scene3d">{ "asset": "rocket", "steps": [ ... ] }</netra-ui>
```

or directly: `new TemplateRegistry(builtinSources()).render("scene3d", spec)`.

## Spec

| Field | Meaning |
|---|---|
| `asset` | One of the catalogue ids, an alias, or a near miss (predicted): `rocket`, `planet`, `solar-system`, `atom`, `gear-train`, `dna`, `system`, `propeller`, `train`, `falcon-9`, `mitochondria`, `neuron`, `brain`, `surface`, `curve`, `scatter`, `loss-landscape`, `neural-net`, `projectile`, `pendulum` |
| `params` | Asset parameters (see `SCENE3D_ASSETS[id].params`) |
| `parts` | Your own primitives, ≤ 80 after ops |
| `ops` | The operator stack (below) |
| `materials` | Your own materials by name (below) |
| `steps` | Narrated keyframes |
| `vars` | Sliders bound to variables used in formulas and physics |
| `labels` | `"all"` or `"callout"` (columns with leader lines) |
| `formula` | LaTeX shown in the corner card |
| `view` | `iso`, `front`, `side`, `top`, `back` |
| `height` | 240–560 px |
| `quality` | `low`, `medium`, `high` (polygon budget) |
| `autoRotate`, `floor` | Booleans |

## Parts

`{ id, type, size, pos, rot, scale, material | color, shader, label, group, anim, noise, points, depth, dir, closed }`

| `type` | `size` / data |
|---|---|
| `box` | `[w,h,d]` |
| `sphere` | `[r]` |
| `cylinder` | `[rTop, rBottom, h]` |
| `cone` | `[r, h]` |
| `torus` | `[R, r]` |
| `capsule` | `[r, length]` |
| `plane` | `[w, h]` |
| `ring` | `[rInner, rOuter]` |
| `lathe` | `points: [[radius, y], …]` spun around y (bottles, domes, fuselages) |
| `extrude` | `points: [[x, y], …]`, `depth` (gears, brackets) |
| `tube` | `points: [[x,y,z], …]` Catmull-Rom spline, `size: [radius]` (vessels, axons, cristae) |
| `arrow` | `dir: [x,y,z]` (length = vector length), `size: [radius]` |

`y` is up, `rot` is degrees, parts of one `group` highlight, explode and label together. `noise: { amp, freq, seed, ridge }` displaces a surface with seeded fractal noise (`ridge` makes folds).

## The operator stack

Ops run in order and reference parts by id **or** group. Describe one blade, then multiply it.

| Op | Effect |
|---|---|
| `{ op: "radial", of, count, axis, center, start, sweep }` | Copies rotated evenly about an axis through `center` |
| `{ op: "ring", of, count, radius, axis, faceOut }` | Copies placed on a circle (engine clusters, bolt circles) |
| `{ op: "array", of, count, offset, rot }` | Copies along an offset, optionally turning each time |
| `{ op: "mirror", of, axis, center }` | Reflected copies across a plane |
| `{ op: "grid", of, counts, spacing }` | A 2-D grid on x/z |
| `{ op: "set", of, color, material, shader, label, group, anim }` | Restyle |
| `{ op: "delete", of }` · `{ op: "add", …part }` | |

`anim.pivot` makes a spin turn about a point other than the part's centre; copies keep their pivot in step. All maths is quaternion-based and exact; the property tests assert regular polygons, involutions and unit norms.

## Motion: the rig

A scene says what moves once, in joint words, in `rig`. Each entry is one rigid assembly; everything attached to its target (children, their children) moves with it.

| Entry | Joint | Use it for |
|---|---|---|
| `{ turn: "fan", axis: "x", at: "@shaft.center", speed: 3 }` | axle, turns without end | rotors, wheels, propellers, drums |
| `{ swing: "door", at: "@door.left", range: [0, 80] }` | hinge, back and forth in degrees | doors, lids, levers, flaps, jaws |
| `{ slide: "piston-*", dir: "y", range: [0, 0.4], stagger: 0.25 }` | slider, back and forth in units | pistons, drawers, valves, presses |
| `{ orbit: "moon", around: "@earth.center", axis: "y" }` | circles another body from where it was placed | planets, electrons, satellites |
| `{ pulse: "heart", kind: "beat" }` | swells in place | hearts, lungs, breathing |
| `{ follow: "gear-b", of: "gear-a" }` | driven at a ratio (teeth, else radius) | gear trains, belts |

The target is a part id, a group, an entity path or a prefix ending in `*`. `at` is an anchor or a point; `axis` (`dir` for a slide) is `"x"`, `"-y"`, a vector or `"self"`. Both have measured defaults: copies on a circle turn about its centre and normal, an edge anchor such as `"@lid.back-top"` is its own hinge line. `stagger` offsets repeated members by a fraction of a cycle so they work in sequence. Verbs have aliases (`spin`, `hinge`, `piston`, `beat`, `gear`...). The rig is kept on the spec, so edits and reviews read it, and a rigged scene normalises to itself.

The rig compiles to the per-part motion below (`spin` / `swing` with `bias` / `slide` / `orbit` with `center`), with world axes and pivots. Motion composes down the hierarchy: a wheel turning on a body that slides does both.

**Repairs when a model writes motion by hand.** Copies are found by shape, never by name, and split into rings (along the axle, then by distance), so a jet's fan and each compressor stage are separate rotors. A ring of copies is one rotor when its parts spin about the ring's axis each about its own middle, spin about their own length (`"self"`, which folds blades), hang on a spinning hub while spinning some other way, or touch a spinning hub without moving. A car's four wheels and planet gears are left alone. Each repair is reported.

## Animation

`{ type: "spin", axis, speed, pivot }` · `swing` (`amp`, `bias`, `pivot`) · `slide` (`axisVec`, `amp`, `bias`) · `orbit` (`radius`, `speed`, `phase`, optional `center` + `axisVec`) · `bob` · `pulse` · `beat` (a heartbeat: `speed` in beats per second, `amp`, `phase` as a fraction of a beat) · `travel` (`from`, `to`, or `path`: a smooth curve through up to 32 points, at constant speed).

A part scales about its own origin, so a chamber that should squeeze toward a seam keeps its origin on that seam (`pos` at the seam, geometry offset from it). The `flow` shader draws a particle through the surfaces it travels inside, which is how a stream of blood shows inside a closed heart.

## Materials and shaders

Presets: `white dark red orange yellow green teal blue purple pink metal chrome steel gold copper aluminium plastic plastic-matte rubber ceramic wood water glass ice emissive`. Define your own as data:

```json
{ "materials": { "brass": { "color": "#b5a642", "metalness": 1, "roughness": 0.25, "clearcoat": 0.3 } },
  "parts": [{ "type": "sphere", "material": "brass" }] }
```

Properties: `color, metalness, roughness, clearcoat, clearcoatRoughness, opacity, ior, emissive, sheen`.
Shaders (TSL, same code on WebGPU and WebGL2): `fresnel-glow`, `atmosphere`, `hologram`, `heat` (cold→hot along y), `flame`, `membrane` (living, noise-displaced), `glow` (pulsing emissive), `toon`.

## Steps (narration and keyframes)

```json
{ "title": "Thrust", "text": "Burning fuel pushes hot gas down and the rocket up.",
  "focus": ["engine", "exhaust"], "explode": 0.6, "formula": "F = \\dot m\\, v_e",
  "show": ["flame"], "hide": ["fairing"], "vars": { "angle": 60 },
  "camera": { "pos": [4, 3, 6], "target": [0, 1, 0] }, "ms": 6000 }
```

The reader presses play: the camera flies to each focus (framed as it will look *after* the step's explode), everything else fades, the text is read word by word, a segmented timeline fills. `vars` animates the sliders; `camera` is an absolute keyframe.

## Math, ML and physics assets

| Asset | What the maths does |
|---|---|
| `surface` | `z = f(x, y)` from a formula (`sin(sqrt(x^2+y^2))*2`), colour-ramped by height; sliders can drive variables |
| `curve` | Spline through `points`, or parametric `x(t), y(t), z(t)` |
| `scatter` | Gaussian clusters from a seeded RNG, labelled axes (PCA, embeddings) |
| `loss-landscape` | Numerical gradient descent on the surface; a learning-rate slider re-runs it |
| `neural-net` | Layers, weights, a forward wave of signal pulses |
| `projectile` | Ideal ballistics; sliders for angle, speed, gravity; live range/apex/flight readout |
| `pendulum` | RK4 integration; sliders for length, gravity, damping; period readout |

Formulas use a safe evaluator (no `eval`): numbers, variables (`x`, `y`, `t`, your slider names), `+ - * / % ^`, `pi e tau`, and `sin cos tan asin acos atan atan2 sinh cosh tanh exp log ln log2 log10 sqrt abs pow min max floor ceil round sign hypot clamp mix sigmoid relu gauss`.

## Gestures

Rotate (drag), zoom (Ctrl/⌘ + wheel, pinch), pan (Shift + drag, right-drag, two fingers), reset (double-click), **Explode**, **Reset**, **Interact** (enables full touch gestures; until then touch keeps native vertical scrolling).

## Extending

```ts
import { registerEngineExtension, configureThree } from "netra-engine/three";

registerEngineExtension(`
  NX3D.registerShader("scanline", (p) => new THREE.MeshBasicNodeMaterial({ color: 0x00ffcc }));
  NX3D.registerAsset("bolt", () => ({ parts: [{ id: "b", type: "cylinder", size: [0.2, 0.2, 2] }], view: "iso" }));
`);
configureThree({ version: "0.187.0", cdn: "https://cdn.jsdelivr.net/npm" });
```

Extension code runs in the same module as the engine, so it must come from you, never from a model. Add the asset to the prompt with a plugin's `templateDocs` / `prompt`.

## Performance notes

Identical parts share one geometry; parts of a group share one material (one shader program, one GPU upload); segment counts scale down for small parts and with `quality`; the loop renders only while something changes or is watched, and pauses in hidden tabs; DPR is capped at 2; floor "shadows" are a soft radial disc, not shadow maps.

## Modelling: any shape, any operation

The catalogue assets are shortcuts. Underneath is a small modelling kernel, so an agent can build and reshape **anything** from data. Free-form solids are signed distance fields (the same idea as OpenSCAD-style CSG and implicit modelling: [Inigo Quilez's distance-function reference](https://iquilezles.org/articles/distfunctions) is the canonical catalogue of these primitives and operators), meshed in the browser with Naive Surface Nets, so booleans are exact, blends are smooth and surfaces are watertight.

| Want | Write |
| --- | --- |
| Blunt every edge | `"modifiers":[{"mod":"round","r":0.05}]` |
| Hollow | `{"mod":"shell","t":0.06}` (open it with a boolean `subtract`) |
| Point or flare | `{"mod":"taper","from":1,"to":0.2,"h":2}` or a `cone` |
| Twist, bend | `{"mod":"twist","k":1.5}`, `{"mod":"bend","k":0.4}` |
| Organic bumps | `{"mod":"displace","amp":0.08,"freq":4}` |
| Symmetry, arrays | `mirror`, `repeat` (grid), `polar` (around an axis) |
| Cut, add, overlap | ops `subtract`, `union`, `intersect` with `of` and `with` |
| Blobs, fused forms | `smooth-union` with blend radius `k`; `smooth-subtract` for a rounded cut |
| Anything else | `{"type":"sdf","sdf":{...graph...}}` with primitives `sphere box cylinder capsule cone torus ellipsoid segment octahedron pyramid` |
| Surface quality | `res` (12-110) and `smooth` (0-12 Taubin passes, no shrinkage) |

Verified numerically (see `test/scene-crud.test.mjs`): meshed volumes match the analytic values for sphere, box, box minus bore, hollow sphere, torus, mirror and polar arrays; every mesh is watertight and outward-facing.

### Look

The default look is toon: banded light and a dark outline on every opaque surface (an inverted hull built from area-averaged normals, so hard edges do not split), turning the theme's primary colour on highlight. `"look":"realistic"` switches to physically based shading with a studio environment.

## Editing: the agent as a creator that can also edit and destroy

A scene is a graph: **parts** (nodes), the **ops** that expand and combine them, and per-part **modifiers**. Whatever can be created can be read, updated and deleted, as data (`applyScenePatch`, `describeScene`):

```
READ    describeScene(scene)        an outline with real ids, groups, shapes, modifiers, ops
PATCH   applyScenePatch(scene, [...])
          add | duplicate | update (set, unset, move, scaleBy; by id, group or ids)
          delete (node, group, ids; ops that used it are cleaned up)
          modifier.add | modifier.update | modifier.remove
          op.add | op.update | op.remove      e.g. change a radial count 3 to 5
          scene (title, view, labels, formula, look...) | params (engine-built assets)
VERIFY  every patch returns a report line; inspectScene() measures the geometry
          (volume, watertight, pieces, holes = genus) and flags an empty boolean
LOOP    failures go back to the model with the scene as it now stands, once
```

Scenes keep their authoring graph (`spec.graph`), so an edit re-expands everything consistently and a normalised scene normalises to itself. Identity is stable: a boolean keeps its base node's id, group, label and colour; operands are consumed unless `keep: true`.

In a chat, the client writes each scene into history as `[3D scene id=...]{json}[/3D scene]`; the model answers with `<netra-ui use="scene3d" edit="ID">[patches]</netra-ui>` and the visual updates **in place** (`artifact_replace`; deleting every node sends `artifact_remove`). The director routes "make the wheels bigger" to this path (`scene-edit` rule).

For agent frameworks: `SCENE_TOOL_SCHEMAS` are ready-made function schemas (`scene_read`, `scene_patch`), and `SceneDocument` adds what a shared editor needs: a revision number, `baseRevision` conflict detection (an agent plan made before the human's edit is rejected, not applied), `atomic` all-or-nothing transactions, and undo/redo.

### Live building

Between `artifact_start` and `artifact_done` a parts-built scene emits `scene_build` events: `meta` (title, view), `add` / `update` / `remove` (each part with its `stack`), then `set` (the finished scene). The frame loads an empty live scene once and receives the steps with `postMessage({ nxScene: { ops } })` (the whole list each time, so a remount replays it). The viewer paces steps so each is visible, speeds up under a backlog, never throws on a bad step, and crossfades to the finished scene mounted offscreen. Edit blocks stream the same way: each completed patch is applied to a running copy and the difference is announced.

### Mesh edits (polygon topology)

`"edit":[{"op":"loopcut"},{"op":"bevel"},{"op":"subdivide"},{"op":"extrude"},{"op":"inset"}]` on a box or cylinder. Faces are named; edges are addressed by the faces they join: `{"between":["top","front"]}`, `{"tag":"top"}`, `{"angle":40}`. Verified: closed manifolds (Euler characteristic 2) for single-edge, loop, all-edge and rounded bevels, textbook Catmull-Clark counts, creased vs smooth volumes.

### Not built yet (honest list)

- Exact B-Rep (CAD) solids and fillets on arbitrary shapes: mesh edits cover boxes and cylinders; free-form solids are implicit. OpenCascade in WASM would be the next step.
- Sub-part names are stable through edits on one part, but not through booleans between parts (a cut changes which faces exist; the topological-naming problem is not solved).
- A vision model does not yet read the 3D screenshots; the probe reports coverage, cropping and flatness from pixels.
