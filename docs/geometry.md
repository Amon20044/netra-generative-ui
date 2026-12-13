---
title: Geometry and export
description: Build meshes from a scene description and export them.
---
A sweep moves a polygon along a path. A loft joins a different polygon at each station along Z. A thread takes a radius, depth, pitch and length in scene units.

```ts
import { meshScene, topology, exportScene } from "netra-engine/geometry";

const column = {
  kind: "sweep",
  profile: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]],
  path: [[0, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0]],
  twist: 60,
};
const scene = { parts: [{ id: "column", type: "polymesh", generator: column }] };

const meshes = meshScene(scene);
if (!meshes.every((mesh) => topology(mesh).closed)) throw new Error("Check the mesh");

const { data, filename } = exportScene(meshes, "glb");
```

## Formats

Keep the scene JSON for editing and motion. Use GLB for geometry with materials. STL, OBJ, PLY, 3MF, faceted STEP and a three view SVG drawing are also available.

Check triangle counts and thin walls before you make a physical part. Closed edges alone do not prove that a model can be printed.

## Measured build times

```demo measurements
```

The comparison times input parsing, mesh building and binary STL export on one machine. It does not include rendering, model latency or network time. The scripts are in `benchmarks/geometry`.
