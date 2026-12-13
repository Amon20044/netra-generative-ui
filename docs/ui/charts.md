---
title: Charts
description: Eight chart kinds drawn as SVG with axes, legend and hover values.
---
The kinds are `bar`, `line`, `area`, `pie`, `donut`, `scatter`, `hbar` and `stacked`.

```ui
{
  "type": "Chart",
  "kind": "stacked",
  "title": "Requests by region, sample data",
  "labels": ["Mon", "Tue", "Wed", "Thu", "Fri"],
  "series": [
    { "name": "Europe", "values": [120, 140, 135, 160, 170] },
    { "name": "Asia", "values": [90, 110, 130, 125, 150] }
  ],
  "unit": "k"
}
```

## Data shapes

```json
{ "labels": ["A", "B"], "series": [{ "name": "Sales", "values": [3, 5] }] }
{ "labels": ["A", "B"], "values": [3, 5] }
{ "data": [{ "label": "A", "value": 3 }] }
{ "data": [{ "x": 1, "y": 3 }] }
```

The last shape is for `scatter`. Rows in the style of Recharts, with one key per series, work too.

## Options and limits

`title`, `unit`, `prefix`, `caption` and `height` (160 to 520). A chart holds up to 8 series and 200 points. `pie` and `donut` use the first series only.

The chart is rendered to SVG before it reaches the page, so it reads correctly with scripts off. Scripts add the hover values.

## In code

`normalizeChart` turns any of the shapes above into one spec, and `renderChart` returns the SVG markup. Both come from `netra-engine/ui`.
