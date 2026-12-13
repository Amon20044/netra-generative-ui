---
title: Predefined layouts
description: Spatial regions and complete answer templates filled with data and reusable components, with zero CSS from the model.
---
A predefined layout decides regions, rows, spans and phone collapse in advance. The model fills named slots with data or reusable components (including your own registered shadcn/ui React components) and writes zero CSS.

Empty slots are omitted automatically, so a screen never shows a half-empty box.

## Spatial placement layouts (`Split`, `TopSplit`, `Bento`)

Use spatial layouts when the model needs explicit left/right, top+left+right or asymmetric bento placement while reusing registered and built-in components:

- **`Split`**: Two-pane side-by-side placement with `ratio` (`"50/50"`, `"60/40"`, `"40/60"`, `"70/30"`, `"30/70"`). Stacks cleanly into one column on narrow screens.
- **`TopSplit`**: Full-width `top` region above a `Split` (`left` + `right` with `ratio`) and an optional `bottom` region.
- **`Bento`**: Responsive 2, 3 or 4 column asymmetric grid where cells specify `span`, `rowSpan` or named areas (`full`, `wide`, `left`, `right`, `top-left`, `top-right`, `tall`).

```ui
{
  "type": "TopSplit",
  "ratio": "60/40",
  "top": {
    "type": "Grid",
    "children": [
      { "type": "Stat", "label": "Monthly spend", "value": "$50k", "delta": 0.19, "invert": true },
      { "type": "Stat", "label": "Cloud", "value": "$17k", "delta": 0.89, "invert": true },
      { "type": "Stat", "label": "Travel", "value": "$3k", "delta": -0.5, "invert": true }
    ]
  },
  "left": {
    "type": "Chart",
    "kind": "bar",
    "title": "Spend by month",
    "labels": ["Jan", "Feb", "Mar", "Apr", "May", "Jun"],
    "series": [{ "name": "Cloud", "values": [9, 10, 16, 18, 19, 17] }],
    "prefix": "$",
    "unit": "k"
  },
  "right": {
    "type": "Table",
    "title": "Changes since January",
    "currency": "USD",
    "columns": ["Category", { "key": "jun", "label": "Jun", "format": "currency" }, { "key": "chg", "label": "Change", "format": "percent", "invert": true }],
    "rows": [["Cloud", 17000, 0.89], ["Software", 6000, 0.2], ["Travel", 3000, -0.5]]
  }
}
```

## Full-answer templates (`Dashboard`, `Report`, `Compare`, `Detail`, `Guide`)

Name any layout with `type`, `layout` or `component`. Every layout expands into ordinary catalogue components, so theming, pruning, custom React components and interactivity share one code path.

```json
{ "type": "Dashboard", "kpis": [["Revenue", "$48k", 0.12], ["Churn", "2.1%", -0.3]] }
```

<!-- ref:layouts -->
