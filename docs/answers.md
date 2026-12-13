---
title: Answer format
description: How prose and visuals share one streamed answer.
---
In the default `flow` mode the model writes Markdown and places visuals inside it. The parser streams text straight through and turns each block into a visual while it arrives.

```txt
Retries should wait longer each time.

<netra-ui title="Retry delays" use="chart">
{"kind":"bar","labels":["1","2","3","4"],"values":[1,2,4,8],"unit":"s"}
</netra-ui>

Stop after the fourth attempt and show the error.
```

## The two tags

| Tag | Use |
|---|---|
| `<netra-ui title="...">` | One visual. Add `use="id"` to fill a [template](/docs/templates) with JSON |
| `<netra-template id="my-card">` | Define a template once, then use it by id |

`netra-ui` also accepts `source="data.path"` to take data your server passed in `data`, `data='{...}'` for inline JSON and `edit="ID"` to change an earlier visual.

An unclosed block is closed at the end of the stream. A stray `<netra-ui` that is not a real tag stays as text. The parser never throws.

## Modes

Set `mode` on the server or let the browser send it.

| Mode | Result |
|---|---|
| `flow` | Prose with inline visuals. The default |
| `markdown` | Text only |
| `artifact` or `html_artifact` | One full HTML document |
| `generative_ui` | A component answer |
| `auto` | Netra picks from the question |

`visuals` is `always` by default. Set `auto` to let the model answer in text when that is better.

## Math

Write `$$ ... $$` for typeset equations.

## Data from your server

Pass records in `data` and ask the model to bind them with `source`. The numbers then come from your application and the model only decides how to show them.
