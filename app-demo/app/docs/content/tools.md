---
title: Scene tools and MCP
description: Let an agent create, edit, measure and export 3D scenes.
---
## Use the MCP server

The package ships a local stdio server. From a built checkout, point your agent at it with an absolute path.

```json
{
  "mcpServers": {
    "netra": {
      "command": "node",
      "args": ["/path/to/Netra/packages/ai-html-artifacts/bin/netra-mcp.mjs"]
    }
  }
}
```

An installed package provides the `netra-mcp` command. One server process owns one document. Files stay in memory unless the host passes `--output-dir` with an existing directory. Only the four most recent exports are kept in memory, so save JSON before you close it.

## Call the same tools from your app

```ts
import { createSceneTools, openAITools, anthropicTools } from "netra-engine/tools";

const session = createSceneTools();
const first = session.call("scene_create", {
  scene: { parts: [{ id: "plinth", type: "box", size: [2, 1, 2] }] },
});

const result = session.call("scene_patch", {
  revision: first.revision,
  opId: "taper-1",
  requireClosed: true,
  patches: [{
    op: "edit.add",
    id: "plinth",
    step: { op: "extrude", faces: { tag: "top" }, distance: 1, scale: 0.6 },
  }],
});

if (result.ok) console.log(session.call("scene_inspect"));
```

Give the tool list to your model and route each call to `session.call`. Keep one session per user. On a revision conflict, read the current revision before you try again. A failed batch leaves the document as it was.

`scene_generate` lists generators. `scene_mesh`, `scene_measure`, `scene_clearance`, `scene_section`, `scene_history` and `scene_export` cover the rest. Keep binary data out of the model context.
