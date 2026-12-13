---
title: OpenUI blocks
description: Every built-in block and the arguments it takes, in order.
---
Arguments are positional.

## The two kinds of UI

`Ui` is predefined. It takes a [Netra UI](/docs/ui) tree or [layout](/docs/ui/layouts), so the model sends data only.

```txt
a = Ui({type:"Dashboard",kpis:[["Revenue","$48k",0.12]],insights:["Pro drives growth"]})
```

`Custom` holds code for what no component covers. It always runs in a sandboxed frame.

```txt
b = Custom("Pendulum","<canvas id='c'></canvas>","canvas{width:100%}")
```

Its HTML is at most 24,000 characters and its CSS at most 8,000.

## Text and data

| Block | Arguments |
|---|---|
| `Heading` | `text` |
| `Note` | `text`, up to 2,000 characters |
| `Bars` | `title, labels, values, unit, caption?` |
| `Line` | `title, labels, values, unit, caption?` |
| `Series` | `title, labels, lines, unit, caption?` with 1 to 5 lines of `[name, values]` |
| `Grid` | `title, items` of `[label, caption]`, up to 24 |
| `Sheet` | `columns, rows`, up to 12 columns and 100 rows |

`labels` is a list that matches `values`, or one prefix that is numbered for you.

## Diagrams and drawing

| Block | Arguments |
|---|---|
| `Flow` | `title, nodes, edges, style?` with 2 to 8 nodes, style `clean` or `sketch` |
| `Diagram` | `title, mode, nodes, edges` with mode `er` or `system` |
| `Sketch` | `title, strokes, caption` on a 100 by 60 canvas, origin top left |

Edges are `[from, to, label]` with node numbers that start at 1.

## 3D

| Block | Arguments |
|---|---|
| `Model` | `asset, params?` picks a ready made scene |
| `Gears` | `teeth, driven, rpm` with teeth 8 to 40, driven 6 to 40, rpm from -60 to 60 |
| `Assembly` | `view, camera, parts, ops, steps` |

A lesson holds one 3D block. See [3D motion](/docs/motion).
