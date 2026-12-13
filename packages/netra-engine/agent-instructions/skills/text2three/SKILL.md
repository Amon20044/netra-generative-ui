---
name: text2three
description: Turn a text description, a researched topic, or a user-supplied reference image into a deterministic, animation-ready 3D scene spec for the netra-engine engine (parts, operator stack, materials, narrated steps). Use when asked to model, show, or explain a physical object, mechanism, organ, system or mathematical surface in 3D.
---

# text2three

Reconstruction by code, not by mesh: you produce a small JSON **scene spec**; the engine renders it deterministically. Original skill, inspired by the staged, quality-gated approach of [img2threejs](https://github.com/img2threejs/img2threejs) (Apache-2.0), adapted to text-first input and to the netra-engine spec.

## Inputs you may be given (handle every one)
| Situation | Do |
|---|---|
| Only text, no tools | Use your own knowledge. State assumptions. Prefer a catalogue **asset** if one fits (`rocket`, `brain`, `mitochondria`, `falcon-9`, `surface`, …). |
| A `search` tool is available | Run **1–3 searches** (the topic, *how it works*, *components parts structure*). Extract: parts, **counts**, **arrangement** (radial / linear / mirrored / stacked), relative sizes, real colours. Prefer a reference page over a summary. Cite nothing you did not read. |
| An image search tool is available | Find 1–3 reference images; follow the image path below. |
| The user supplies an image | Follow the image path below. |
| Formula / mathematical object | Use `surface`, `curve`, `scatter`, `loss-landscape`, `projectile`, `pendulum` with a formula and `vars` sliders. |

## Pipeline (do the stages in order; do not skip the gates)
1. **Classify**: object, mechanism, organism/anatomy, system/diagram, or mathematical. Decide *asset vs parts*. Read `references/pipeline.md`.
2. **Inventory** (`references/quality-gates.md`): list parts, counts, arrangement, symmetry, moving parts, and the 3–6 ideas a learner must see. Every identity-defining detail needs a part or a material.
3. **Decompose into ONE of each repeated part + ops.** Never type 8 identical engines. Use `radial`, `ring`, `array`, `mirror`, `grid`. Read `references/ops-recipes.md`.
4. **Assign groups, labels, colours.** Group related parts; one short label per important group (≤ 3 words); distinct, saturated colours so parts read at a glance; materials from the preset list or your own JSON.
5. **Animate with purpose**: `spin` with a `pivot` for blades and wheels, `orbit`, `travel` for signals/packets/ATP, `pulse` for exhaust, shaders (`flame`, `membrane`, `glow`) for living or hot things.
6. **Explain**: write 3–6 `steps` (one or two spoken sentences, 12–30 words, a `focus` group each, an `explode` where it helps, a `formula` where a law applies).
7. **Normalize and check** with `normalizeScene3D(spec)`: it must return a scene; part count ≤ 80; every step `focus` names an existing group; no part hides another at the default view.
8. **Look** (if you can render): screenshot at the default view and one exploded view; fix clipping, tiny parts, overlapping labels.

## Image path (reference image given or found)
Estimate, do not trace: silhouette → primitives; repeated features → ops; colour palette → materials; proportions → a ratio table (height : width : depth). Record what the image shows that text would not (count, symmetry, parts you did not know). Keep the model code-only: no downloaded meshes, no textures from the image.

## Output
A single JSON object for `<netra-ui title=".." use="scene3d">…</netra-ui>`, plus two sentences of prose that give the *why*. Spec reference: `docs/three.md`.

## Hard rules
- Units are roughly metres; keep the object within ~8 units, centred, **y up**, `rot` in degrees.
- ≤ 30 hand-written parts; ops expand to ≤ 80.
- Colours are `#hex` or presets; formulas use only the safe grammar (see `docs/three.md`).
- Never output Three.js code or URLs. Never invent counts you could not justify: say "about" in the prose.
- A text-only user may be on a screen reader: put the explanation in the Markdown too.
