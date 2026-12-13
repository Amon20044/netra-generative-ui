---
title: Netra UI
description: A catalogue of components a model can compose from a small JSON tree.
---
A model writes JSON. The renderer turns it into themed, responsive HTML, and a small runtime makes tabs, tables, charts, forms and flowcharts work. You can draw the same JSON from your own code with no model at all.

## The shape of a spec

Each node is `{ "type": "Card", ...props, "children": [...] }`. A plain string is a `Text` node. An array is a `Stack`.

```ui
{
  "type": "Card",
  "title": "Deploy status",
  "badge": "healthy",
  "tone": "good",
  "children": [
    "All three regions are serving traffic.",
    { "type": "KeyValue", "items": [{ "key": "Version", "value": "2.4.1" }, { "key": "Rollout", "value": "100%" }] }
  ]
}
```

## It forgives what models write

- Props may sit under `props`.
- `{ "Card": { "title": "Hi" } }` works as a short form.
- Common names map to the catalogue, so `DataTable` becomes `Table` and `h2` becomes `Heading`.
- A type prefixed `ui:`, `nx:` or `shadcn:` loses the prefix.
- An unknown type is mapped to the closest known one.
- Malformed input never throws. `renderUi` returns an empty string if there is nothing to draw.

## Empty content is left out

A component that lacks its required content is dropped. A container with no children left is dropped too, and a container with one child is unwrapped.

```ui
{
  "type": "Stack",
  "children": [
    { "type": "Table", "rows": [] },
    { "type": "Card", "title": "Notes", "children": [] },
    { "type": "Alert", "tone": "info", "text": "Only this alert was drawn. The empty table and the empty card were skipped." }
  ]
}
```

## Layout rules

- A grid places at most three items per row unless you set `cols`, which accepts 1 to 6.
- Rows are balanced. Four items make two rows of two.
- A short last row stretches to fill the width.
- On a narrow screen, grids collapse to one column. Small items such as `Stat`, `Badge` and `Button` keep their columns.
- The kit measures its own container, so it is compact in a narrow chat column and roomier on a wide page.

## Tones

`primary`, `info`, `good`, `warn`, `bad` and `muted`. Words such as `success`, `warning`, `danger` and `error` map to these.

## Limits

One spec can hold up to 400 nodes, 10 levels of nesting, 500 table rows, 16 table columns and 4,000 characters in one text value.

## Next

- [Components](/docs/ui/components)
- [Predefined layouts](/docs/ui/layouts)
- [Use it in your app](/docs/ui/react)
