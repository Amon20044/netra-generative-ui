---
title: Start with Netra
description: Turn a streamed answer into a chart, a form or a 3D scene that people can explore right inside your app.
---
## Try a component

Select a column to sort these sample results. Switch to **JSON** to see the data Netra reads or **React** to copy a working component. This example runs without a model or an API key.

```ui
{
  "type": "Table",
  "columns": ["Channel", "Visitors", "Signups"],
  "rows": [
    ["Organic search", 4210, 387],
    ["Direct", 2590, 201],
    ["Referrals", 1830, 264]
  ],
  "sortable": true
}
```

## Install the library

```install
netra-engine
```

Already using React? Use the React example above in a client component. In plain JavaScript, use [mountUi](/docs/api/ui) to render the same data. For a full chat, [connect a streaming model](/docs/quickstart).

## Choose what to build

- [Add a chat to your app](/docs/quickstart). Connect a model on your server and render its first answer in React.
- [Use your own components](/docs/ui/react). Register your design system and pass validated props to it.
- [Build an interactive 3D lesson](/docs/three). Start with a scene, then add labels, movement and camera controls.
- [Give your coding agent a brief](/docs/agent). Share the package reference with Codex, Claude Code or Cursor.

## How answers work

Your model can mix Markdown with small blocks of structured data. Netra reads each block as it arrives. A [component](/docs/ui/components) turns values into a view. A [layout](/docs/ui/layouts) puts several views together. Use the [HTML sandbox](/docs/ui/sandbox) for a custom interaction.

For an existing stream, start with the [standalone parser](/docs/parser). It separates prose and visuals without loading React. If you want to describe an entire lesson with one assignment per line, see [OpenUI Lang](/docs/openui).
