---
title: Flowcharts, tabs and sheets
description: Show the main path first, compare alternatives in place and keep optional detail one click away.
---
Start with the question the reader needs to answer. For a delivery, show where the order goes next. Keep the tracking number and the carrier in a sheet. Let the reader switch between the two outcomes without losing their place.

## Trace a decision

```ui
{
  "type": "Flowchart",
  "nodes": [
    {"id":"start","title":"Order placed","tone":"info"},
    {"id":"stock","title":"In stock?","icon":"boxes"},
    {"id":"ship","title":"Dispatch","tone":"good"},
    {"id":"wait","title":"Wait for stock","tone":"warn"}
  ],
  "edges": ["start>stock","stock>ship:Yes","stock>wait:No"],
  "views": [
    {"label":"Available","on":["start","stock","ship"]},
    {"label":"Back order","on":["start","stock","wait"]}
  ]
}
```

Netra lays out flowcharts from top to bottom on every screen. Siblings share a row. A retry can return up a side lane. Old horizontal direction hints are ignored. An explicit rank can push a step later, but a child still follows its parent. In edit mode, drag sideways to adjust spacing.

## Separate views from detail

```ui
{
  "type":"Tabs",
  "tabs":[
    {"label":"Overview","children":[
      {"type":"Text","text":"The parcel leaves today."},
      {"type":"Sheet","label":"Delivery details","title":"Shipping details","icon":"truck","children":[
        {"type":"Text","text":"Example carrier · Standard delivery"},
        {"type":"Badge","text":"Dispatched","tone":"good"}
      ]}
    ]},
    {"label":"History","icon":"clock","children":[
      {"type":"Text","text":"Payment received yesterday. Packed this morning."}
    ]}
  ]
}
```

Use tabs for parallel views of one topic. Keep required information in the first view and use a sheet for supporting details. A table works better for comparing several records at once. Give a branch a short label such as **Yes** or **No** even if its color makes the outcome seem obvious.

## Choose icons and color

A supplied icon takes priority. Netra recognizes common concepts such as storage, dispatch and review. A flow node with no match gets a small initial. Set `icon: "none"` to omit it. To use a domain symbol, register an SVG in trusted application code with [registerIcons](/docs/ui/icons) and pass its name. Avoid accepting raw SVG from model output as an icon.

Use `info` for context, `good` for success, `warn` for attention and `bad` for a failed outcome. Set `tone: "muted"` for a secondary item. Always include a text label.
