---
title: Flowcharts
description: Card diagrams with branches, views and editing built in.
---
Flowcharts always run from top to bottom. Omit the direction field. A loop returns along the side. [Try a branching example](/ui#component=Flowchart) or [pair a flowchart with tabs and sheets](/docs/ui/composition).

Use `Flowchart` for architecture, pipelines, hierarchies and decision flows. For UML, sequence or ER diagrams, use [Mermaid](/docs/diagrams).

```ui
{
  "type": "Flowchart",
  "title": "How a request is answered",
  "nodes": [
    { "id": "u", "title": "Question", "icon": "message-square" },
    { "id": "m", "title": "Model", "text": "Streams text", "tone": "primary" },
    { "id": "d", "title": "Predefined UI", "chips": ["data only"] },
    { "id": "c", "title": "Custom UI", "chips": ["sandboxed"] },
    { "id": "p", "title": "Your page", "tone": "good" }
  ],
  "edges": ["u>m", "m>d", "m>c", "d>p", "c>p"],
  "views": [
    { "label": "All", "on": ["u", "m", "d", "c", "p"] },
    { "label": "Predefined path", "on": ["u", "m", "d", "p"] }
  ]
}
```

## Nodes

`{ id, title, text?, eyebrow?, icon?, tone?, chips?, size?, rank?, shape? }`. `size` is `wide` or `full`. `shape` is `pill`, `diamond`, `circle` or `note`.

## Edges

An edge is an object `{ from, to, label?, style? }`, an array `[from, to, label]` or a short string.

| String | Meaning |
|---|---|
| `a>b` or `a->b` | Arrow from a to b |
| `a~>b:label` | Dashed arrow with a label |
| `a<>b` | Arrows both ways |
| `a--b` | Line with no arrow |

## Views

A view is `{ label, on: [ids], stats?: [{ label, value }], note? }`. Each view becomes a tab that lights up its nodes. A flowchart holds up to 48 nodes, 120 edges and 8 views.

## Editing

The reader can press **Edit** to change the diagram.

- Drag a node sideways to move it, and double click to rename it.
- **Add** puts a new step after the selected one. **Connect** links two steps.
- Pick a color swatch for the selected node.
- **Delete**, or the Delete key, removes the selection. Escape cancels.
- **Tidy** lays the diagram out again.
- **Copy JSON** copies the current diagram so you can save it.

Each change also raises a `diagram-change` [event](/docs/ui/forms) with the new spec, so your app can store it.

## Drive it from code

In a page that runs the kit, `window.NXK.flow(element)` returns a controller.

```ts
window.NXK.flow(element).view(1);
window.NXK.flow(element).highlight(["m", "d"]);
```
