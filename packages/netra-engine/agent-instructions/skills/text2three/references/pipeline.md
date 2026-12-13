# Pipeline details

**Asset or parts?** If a catalogue asset matches ≥ 80% of the subject, use it and customize with `params`, `steps` and extra `parts`. Otherwise build from parts. Catalogue and groups: `SCENE3D_ASSETS`.

**Research brief → spec mapping**
| Brief says | Spec |
|---|---|
| "three blades" | one `blade` part + `{op:"radial", count:3}` |
| "nine Merlin engines, one centre and eight in a ring" | `engine-center` + `engine` + `{op:"ring", count:8}` |
| "eight wheels per side" | one wheel + `array` + `mirror` |
| "two hemispheres" | one hemisphere + `{op:"radial", count:2, axis:"y"}` |
| "ridged / folded surface" | `noise: {ridge:true}` |
| "membrane, living" | `shader:"membrane"` |
| "signal / ATP / packet travelling" | `anim:{type:"travel", from, to}` |

**Camera**: `view` chooses the default; steps may set `camera:{pos,target}` or `focus` a group (the camera frames the post-explode pose).

**Honesty**: if sources disagree, choose the most common and say so in the prose.
