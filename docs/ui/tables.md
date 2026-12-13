---
title: Tables
description: Sorting, search, pages, number formats and status badges with no code.
---
```ui
{
  "type": "Table",
  "caption": "Services, sample data",
  "columns": [
    "Service",
    { "key": "status", "label": "Status" },
    { "key": "cost", "label": "Cost", "format": "currency" },
    { "key": "growth", "label": "Growth", "format": "percent" }
  ],
  "rows": [
    ["API", "healthy", 1820, 0.08],
    ["Worker", "at risk", 940, -0.04],
    ["Search", "healthy", 610, 0.02],
    ["Billing", "failed", 300, -0.11],
    ["Email", "in progress", 120, 0.19]
  ]
}
```

## Columns and rows

A column is a string or `{ key, label, align, format }`. Rows are arrays in column order, or objects keyed by the column key.

| Format | Result |
|---|---|
| `text` | The value as written |
| `number` | Grouped digits |
| `currency` | Money in `currency`, default `USD` |
| `percent` | A ratio shown as a percentage |
| `date` | A readable date |
| `badge` | A colored status pill |

## What happens on its own

- Numeric columns align right.
- Columns named like `status`, `state`, `stage`, `priority`, `result`, `health` or `level` become badges. Words such as `healthy`, `at risk` and `failed` get matching colors.
- Negative values in growth, delta and change columns are colored.
- Search appears when there are more than 8 rows. Set `search` to force it on.
- Pages hold 10 rows. `pageSize` accepts 5 to 100.
- Columns sort on click unless `sortable` is `false`.

On a phone the table scrolls sideways inside its own box.
