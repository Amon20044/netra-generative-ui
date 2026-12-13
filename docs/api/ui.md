---
title: netra-engine/ui
description: The catalogue, the renderer and the theme helpers.
---
| Export | What it does |
|---|---|
| `renderUi(input, { mode, vars, idPrefix })` | Spec to HTML. Never throws |
| `normalizeUi(input)` | Spec to a clean tree, or `null` |
| `mountUi(element, spec, options)` | Render into an element, returns `update` and `destroy` |
| `ensureUiKit(document, { nonce })` | Add the styles and runtime once |
| `UI_COMPONENTS`, `UI_LAYOUTS` | The catalogue as data |
| `resolveUiType`, `resolveUiLayout` | Map a written name to a canonical one |
| `expandUiLayout` | Layout to component tree |
| `buildUiCatalogPrompt`, `buildUiLayoutPrompt` | Prompt text for your own model calls |
| `themeVars`, `themeCss`, `NETRA_THEMES` | [Theming](/docs/ui/theming) |
| `renderChart`, `normalizeChart` | Charts on their own |
| `parseFlowEdges` | Read the short edge strings |
| `UIKIT_CSS`, `UIKIT_RUNTIME`, `buildUiKitHead`, `usesUiKit`, `ensureUiKit` | For your own HTML shell |

## Tell a model about the catalogue

```ts
import { buildUiCatalogPrompt, buildUiLayoutPrompt, renderUi } from "netra-engine/ui";

const system = [
  "Answer with one JSON UI spec and nothing else.",
  "Layouts:", buildUiLayoutPrompt(),
  "Components:", buildUiCatalogPrompt(),
].join("\n");

const html = renderUi(JSON.parse(reply), { mode: "inline" });
```

`netra-engine/ui/react` exports `NetraUi` and `NetraUiStyles`.

## All exports

<!-- exports:ui -->
