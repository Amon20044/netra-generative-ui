---
title: Catalogue tree
description: How a model finds the right component without reading the whole catalogue.
---
Start with the smallest component that answers the question. A single value might need a Stat. A decision with alternative paths calls for a Flowchart. So the catalogue is a tree. The prompt carries the core branch in full and only names the others. The planner opens the extra branches a question needs, and an agent with tools can open more on its own.

## Branches

<!-- ref:branches -->

## What the model sees

`buildUiTreePrompt` writes the catalogue part of the prompt in four pieces:

1. **Pick by job.** One hero per answer. A number that matters is a `Stat`; time, shares or ranking is a `Chart`; "what if" or "how much" is a live calculator; how parts connect is a `Flowchart`; real rows are a `Table`.
2. **Signatures** for the core branch and every opened branch. One line per component, with its arguments in order.
3. **An index** of the closed branches: names only, written as `{"type":"Name", ...props}`.
4. **Recipes** whose branches are all open, and one line on how to compose them.

With every branch closed the catalogue part is about 4.4K characters. With all of them open it is about 5.2K.

```ts
import { buildUiTreePrompt, pickUiBranches } from "netra-engine/ui";

const branches = pickUiBranches("Show the agent's tool calls and test results"); // ["agent"]
const catalogue = buildUiTreePrompt({ branches });
```

`pickUiBranches` matches plain words in the question. The built-in director (`director` module) can also name branches itself in its plan as `"kit": ["forms", "overlays"]`. The two lists are merged.

## Compact tuples

Models write components as short arrays in signature order. A last object sets anything by name.

```ui
["Grid",
  ["Stat", "Revenue", "$48.2k", 0.12, [31, 35, 40, 48]],
  ["Stat", "Churn", "2.1%", -0.3, [3, 2.8, 2.4, 2.1]]
]
```

An array counts as a child component only once every required argument before it is filled. So `["Table", ["Task", "Owner"], rows]` keeps `"Task"` as a column name even though `Task` is also a component.

## Tools for agents

Agents that call tools can walk the tree instead of loading it. The tools are stateless and safe to cache.

| Tool | Arguments | Returns |
|---|---|---|
| `ui_ls` | `path`: `/`, `/ui`, `/ui/<branch>` or `/recipes` | The entries at that path, one line each |
| `ui_read` | `path`: `/ui/<branch>/<Name>`, `/recipes/<name>` or `/rules/choose` | A signature, when to use it and an example to copy |
| `ui_search` | `query`: the need in plain words | Matching components and recipes, best first |

```ts
import { uiCatalogTools, callUiCatalogTool } from "netra-engine/ui";

// Pass uiCatalogTools to your model as tool definitions, then answer each call:
const text = callUiCatalogTool("ui_search", { query: "monthly loan payment" });
// /recipes/live-calculator  Live what-if calculator: Any question with a number that depends on choices ...
```

`callUiCatalogTool` never throws. An unknown tool or path returns a short message that points back to the tree. The hosted MCP server at `https://netra.arisyn.studio/mcp` offers the same three tools.

## Walk the tree from a local agent

Run `npm run build:pkg` in the repository. Point your MCP client at the absolute path to the local executable.

```json
{
  "mcpServers": {
    "netra": {
      "command": "node",
      "args": ["/absolute/path/to/Netra/packages/ai-html-artifacts/bin/netra-mcp.mjs"]
    }
  }
}
```

Give the agent this instruction.

```txt
Read /rules/choose first. If the core signature covers the request, stop searching.
For a missing component use ui_search with the task, then ui_read on the best match.
For a multi-part answer inspect /recipes before asking for custom HTML.
Use vertical flowcharts for decisions. Preserve supplied numbers and units.
Reuse node IDs on follow-ups. Never invent an API or a binding.
```

In your application, `searchUiCatalog("flow chart", 3, "core")` returns ranked records with a name, path, use and score. Pass the selected path to `uiRead`. Cache results by library version. The UI tools inspect a catalogue. They don't read your file system.

## Recipes

Recipes are ready compositions in Netra's own design tokens. Copy one, put in the real data, then mix its parts with any other component.

<!-- ref:recipes -->
