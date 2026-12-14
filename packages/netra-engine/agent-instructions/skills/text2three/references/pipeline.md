# Pipeline details

**Asset or parts?** If a ready asset is the thing asked for, use it by its exact id and customize it with `params`, `steps` and extra `parts`. Otherwise build from parts. The assets, their groups and their params are in `SCENE3D_ASSETS` from `netra-engine/three`, and in the guide `buildScene3dRule()` prints.

**Research brief → spec mapping**
| Brief says | Spec |
|---|---|
| "three blades" | one `blade` part + `{op:"radial", count:3}` |
| "nine Merlin engines, one centre and eight in a ring" | `engine-center` + `engine` + `{op:"ring", count:8}` |
| "eight wheels per side" | one wheel + `array` + `mirror` |
| "two hemispheres" | one hemisphere + `{op:"radial", count:2, axis:"y"}` |
| "ridged / folded surface" | `noise: {ridge:true}` |
| "membrane, living" | `shader:"membrane"` |
| "signal / ATP / packet travelling" | `anim:{type:"travel", from, to}`, or `path:[[x,y,z],...]` for a curve |

**Camera**: `view` chooses the default (`iso`, `front`, `side`, `top`, `back`). Steps may set `camera:{pos,target}` or `focus` a group, and the camera frames the exploded pose.

**Honesty**: if sources disagree, choose the most common and say so in the prose.
