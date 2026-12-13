---
title: Diagrams
description: Flowcharts for architecture and pipelines, Mermaid for UML.
---
Netra gives the model two diagram tools.

## Flowchart component

For architecture, pipelines, hierarchies and decision flows. It has card nodes, views and editing. See [Flowcharts](/docs/ui/flowchart).

```txt
<netra-ui title="Deploy pipeline" use="flowchart">
{"nodes":[{"id":"a","title":"Build"},{"id":"b","title":"Test"},{"id":"c","title":"Ship"}],"edges":["a>b","b>c"]}
</netra-ui>
```

## Mermaid

For UML, ER, sequence, class, state, gantt, mind map, timeline, user journey, git and C4 diagrams, the model writes Mermaid source.

```html
<pre class="nx-diagram" data-title="Sign in">
sequenceDiagram
  Browser->>Server: password
  Server-->>Browser: session cookie
</pre>
```

The engine applies your theme, so the source needs no style lines. `configureDiagrams` changes where Mermaid is loaded from.

```ts
import { configureDiagrams } from "netra-engine";
```

## In OpenUI lessons

Use the `Flow` and `Diagram` [blocks](/docs/openui/blocks).
