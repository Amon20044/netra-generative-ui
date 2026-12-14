# Netra 3D audit at 873b3e7

The public engine is the implementation target. Studio consumes the registry package. Its private working copy also has experimental rim alignment, symmetry, glow and camera changes. Those edits stay separate. The two most recent public commits changed packaging and UI. They did not reconcile the spatial paths.

## Execution map and decisions

| Owner under packages/netra-engine/src | Decision | Evidence and boundary |
| --- | --- | --- |
| server/createFlowStream, three/streamParts, liveDiff | Refactor | Live parts are normalized as prefixes and diffed by ID. A late dependency can change an earlier part. A separate final set builds a second viewer. |
| three/spec, frames, entities, repairs | Isolate | Normalization expands recipes, infers ownership, converts local frames, moves details, drops duplicates, creates symmetry and reassigns motion. A saved graph stores pre-operation parts. Heuristics belong to compatibility authoring only. |
| three/recipes, wheelset, roadster, recipeDescs | Keep separate | Explicitly selected content. No asset name should affect strict placement. |
| three/anchors, hierarchy, ops | Refactor | Six attachment passes, depth guards of eight and sixteen, and proximity votes for declared spaces. Array trimming and radial alignment alter authored transforms. |
| three/rig, drivers, engine | Isolate | Rig selectors and rotor sensing infer assemblies. The viewer reconstructs animated hierarchies from world poses. Check world poses against independent reference transforms. |
| three/solids, meshkit, csg, sdf, sdfParts | Keep and verify | Solid tessellation, topology editing, polyhedral booleans and sampled implicit surfaces are distinct kernels. A rotated Y-axis implicit torus intentionally becomes a Z-axis scene primitive. |
| geometry, three/analysis, exporters, assembly | Keep and verify | Headless solids feed triangle queries, BVH, mass and export. Native viewer geometries have different sampling. Export success alone does not prove parity. |
| three/inspect | Replace duplicated extents | Two local box definitions disagree about torus orientation. SDF bounds only added translation. Semantic warnings such as wheel names are advisory. |
| three/engine, inject, iframe | Refactor | Static and live limits are 160 versus 320 in ops. Live fingerprint excludes vertices, code and profiles. Static key samples OBJ ends. Live disposal does nothing even for cloned materials. |
| three/document, patch, studio, tools, math | Refactor | Document getters and receipts alias committed state. Tool operations and the editor normalize scenes again. Protect history, revisions and replay. |
| scripts/gen-three-engine.mjs | Keep delivery mechanism | TypeScript parses embedded source for syntax and inlines kernels for the iframe. Generated nocheck files have no independent type guarantee. Edit original sources only. |

## Reproduced before edits

On the published API a parent at x=10 with declared world child x=1 produced x=11. A local child x=11 produced x=11 instead of 21. A reverse ordered chain of 15 cubes with right anchor offsets produced nine reports and no position on the last cube. Inspection reported half extents [2.25,0.25,2.25] for torus [2,0.25]. Mutating a returned document size changed the next read at revision zero. These probes are engineering regressions, independent of any model.

## Status after the reconstruction (working tree, 2026-12-14)

| Area | What changed | How it is checked |
| --- | --- | --- |
| Coordinate contract | Local is the default, as in three.js. A scene declares `"space":"world"` to write scene positions. World input is converted to parent-local once (`toLocalAuthoring`), and the saved graph is always local. The name and proximity votes for the authored space are gone. | invariants: local and world authoring of the same random tree agree. frames: the generated crane fixture is flagged when read as local and is clean when read as world. |
| Placement | Kahn order over parent, at, span and mate. One placement and one orientation per part with a fixed precedence. Every ignored field is reported. Unresolvable parts and their dependents are dropped and reported. | invariants: anchor, span and mate residuals, declaration order, a broken reference drops only its dependents. |
| Hierarchy | Rigid transforms compose as `THREE.Object3D`. Composed quaternions are renormalised, so deep chains do not drift. A parent's scale does not scale its children (documented). | invariants: random trees against `THREE.Object3D`, any depth and angle. |
| Heuristics | Removed: verified models, clean stage, exact fixes, rotor fixing, symmetry completion, duplicate dropping, detail snapping, hinge-to-origin, rig patterns, the end-on view switch and automatic see-through casings. Asset lookup is an exact id or listed alias. | invariants: the same random scene under loaded names (wheel, hinge, rotor, casing) or arbitrary ones builds identically. |
| Reporting | `auditPart` reports unknown properties, invalid values, clamps, truncation and modifiers that do not apply. Over `MAX_PARTS` is an error. A failed generator draws nothing. | three, tool-contract-3d: every repair message on a junk part. |
| Inspector | New `detached-child` and `coincident-copies`. `self-spinning-copies` is geometric (co-circular ring of same-shape parts). `hidden-label` tests the true extrude outline, then casts rays from area-weighted surface samples in 26 directions against the real meshes of other groups. Findings that may be intended are `info`. | tool-contract-3d catalogue guard, frames fixtures, the sight test (sealed hood flagged, open lathe hood and a bond between atoms clean). |
| Headless solids | A lathe is revolved exactly as `THREE.LatheGeometry` draws it: an open profile is an open surface, axis to axis is solid, a closed loop is a ring. | solid-kernel: no axis vertices for an open profile. |
| Review loop | Measured problems are inspector findings only, before and after. Builder losses are tracked per scene until a correction lands. An invalid patch is resent with its errors. | tool-contract-3d: a correction lands, an invalid one is retried, a worse one is refused, an ignored one stays counted. |
| Planner | A model planner's answer stands, with its `declined` list as the refusals the vetoes apply. Keyword refusals are the offline fallback. | decision, review, tool-contracts, flow tests. |
| Streaming | Live parts are normalised with the same pipeline as the final scene. | invariants: streaming parity through `diffParts` and `normalizeLive`. |

Still open: with no model planner (or when it gives no answer) the request router (`planner/graph.ts`) still reads English keywords. That is the offline fallback, a cost and latency choice, not part of the scene contract. Chart currency symbols and the lab's detection of `dt` and mouse use read the shape of data and code, not meaning from words.

This is a source audit of the listed paths. It does not certify every geometry, shader, importer or GPU backend.
