---
title: 3D scenes
description: The model describes a scene and the engine renders it.
---
The model sends a scene description. The engine handles the camera, gestures, lighting, explode view and reset. The model never writes rendering code.

```txt
<netra-ui title="Gear train" use="scene3d">{"asset":"gear-train"}</netra-ui>
```

A scene is either a ready made asset or a set of parts with operations such as `radial`, `ring`, `array`, `mirror` and `grid`. Parts can carry animation, and a scene can carry narrated steps.

## Server options

| Option | Default | What it does |
|---|---|---|
| `scene3d` | `true` | Allow 3D answers |
| `review3d` | `2` | Review passes on a generated scene |
| `parallelScene` | `false` | Build the scene in a second model call |
| `referenceImages` | `false` | Look up reference pictures |
| `scenes` | | Scenes your application already has |

## In your code

`netra-engine/three` exports `normalizeScene3D`, `applyScenePatch`, `diffParts` and `buildSceneCatalog`. `netra-engine/geometry` builds meshes and [exports files](/docs/geometry).

See [3D motion](/docs/motion) for axes and units, and [scene tools](/docs/tools) to let an agent edit scenes. The hosted product also provides a studio workspace.
