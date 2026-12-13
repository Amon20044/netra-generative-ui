---
title: A 3D heart lesson
description: Build a lesson with a beating model, a vertical circulation path and a text alternative.
---
[Open the heart on the landing page](/#heart). Drag to rotate, pause the beat, then select **Lungs**. The corresponding vessels light up while the written explanation stays in view.

## Start with a scene

Send this block through the Netra artifact renderer with 3D enabled. The built-in recipe supplies the chambers, vessels, flowing particles and animation.

```txt
<netra-ui title="How the heart works" use="scene3d">{"asset":"heart"}</netra-ui>
```

To inspect what the recipe produced before you render it, use the repository build.

```ts
import { normalizeScene3D } from "netra-engine/three";

const scene = normalizeScene3D({ asset: "heart" });
if (!scene) throw Error("Missing recipe");
console.table(scene.parts?.map(({ id, group }) => ({ id, group })));
```

## Give the reader a path

```ui
["Flowchart",[["right","Right heart"],["lungs","Lungs"],["left","Left heart"],["body","Body"]],["right>lungs","lungs>left","left>body","body~>right"]]
```

The right side sends blood to the lungs to pick up oxygen. Blood returns to the left side, which pumps it out to the body. The illustrated rate of 69 beats per minute comes from the animation. It is neither a measurement nor a diagnostic reading. See [how blood flows through the heart](https://www.nhlbi.nih.gov/health/heart/blood-flow).

## Connect a lesson to the viewer

The landing page uses its own host controls. The generic flowchart and scene blocks work independently. To link them, store the selected step in your app and map it to stable part IDs from the normalized scene. The example uses the right ventricle and pulmonary arteries for the lungs step.

Use the frame's ready event before sending a command. Verify the source window, allow only named commands and never send arbitrary code to the viewer. Keep the diagram and text available when the model cannot load. Test reduced motion, keyboard controls, a narrow screen and a full pause, explode, contract and reset cycle.

For a new model, read [3D scenes](/docs/three), [motion](/docs/motion) and [geometry](/docs/geometry).
