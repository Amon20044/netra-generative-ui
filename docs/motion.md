---
title: 3D motion
description: Axes, units and pivots for Assembly blocks that move correctly.
---
Y is up. A cylinder starts along Y. A wheel rolling along X turns about Z. Set its center one radius above the track.

```rotor
root = Lesson("Rotor",[a])
a = Assembly("iso","perspective",[{id:"hub",type:"sphere",size:[0.24],pos:[0,1,0],label:"Hub"},{id:"blade",type:"box",size:[0.18,1.6,0.09],pos:[0,1.8,0],anim:{type:"spin",axis:"-z",speed:2,pivot:[0,1,0]}}],[{op:"radial",of:"blade",axis:"z",count:3,center:[0,1,0]}],[])
```

## Rules

- Spin takes a signed world axis, or `self` for the part's own main axis.
- Spin speed is in radians per second and phase is in radians.
- Static rotations and swing amplitude are in degrees.
- A pivot inside a parent uses the parent's coordinates. For a rigid unit, animate the parent.
- Mirror across `xy`, `xz` or `yz`. Use `array` for repeated offsets, `radial` for copies around a shaft and `subtract` for a bore.

## Preview while it streams

```ts
import { createAssemblyPreview, sceneForBlock } from "netra-engine/openui";
import { diffParts } from "netra-engine/three";

const preview = createAssemblyPreview();
const seen = new Map();

// For each delta from the model
const partial = preview(delta);
if (partial?.parts) appendSteps(diffParts(seen, partial.parts));

// When the whole block validates
const spec = sceneForBlock(block);
if (spec) appendSteps([{ op: "set", spec }]);
```

`appendSteps` is your function. Add the steps to the `liveOps` you pass to `HtmlArtifactPreview`, and keep the validated scene for replay.
