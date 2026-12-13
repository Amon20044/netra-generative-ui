---
title: Templates
description: Built-in components the model fills with JSON, and your own templates.
---
A template is markup written once. The model picks it by id and sends JSON, so it never writes the markup again.

```txt
<netra-ui title="This week" use="stat-grid">{"items":[{"label":"Signups","value":"1,204","delta":0.08}]}</netra-ui>
```

## Built-in templates

This table is generated from `BUILTIN_TEMPLATES`.

<!-- ref:templates -->

## Your own templates

Pass `templates` on the server. The keys are ids and the values are template source.

```ts
createArtifactRoute({
  options: {
    generateTextStream,
    templates: {
      "plan-card": "<article><h3>{{name}}</h3><p>{{price | currency}} a month</p></article>",
    },
  },
});
```

## Template language

| Syntax | Meaning |
|---|---|
| `{{name}}`, `{{a.b}}` | Insert a field, escaped |
| `{{price \| currency}}` | Format a value |
| `{{#each items}} ... {{/each}}` | Repeat |
| `{{#if total > 3}} ... {{else}} ... {{/if}}` | Condition |
| `{{#unless done}} ... {{/unless}}` | Negated condition |

Formatters are `number`, `currency`, `percent`, `compact`, `pct`, `upper`, `lower`, `title`, `truncate`, `date`, `default`, `join`, `length`, `json` and `jsonraw`. Templates are interpreted and never run through `eval`.

`renderTemplate(source, data)` renders one in your own code.

## Plugins

`definePlugin` bundles templates, icon sets, CSS and a short prompt rule under one name. Pass it in `plugins` for one request, or call `registerPlugin` once for the whole process.

```ts
import { definePlugin } from "netra-engine/server";

const acme = definePlugin({
  name: "acme",
  templates: { "acme-card": "<article><h3>{{title}}</h3></article>" },
  templateDocs: { "acme-card": "{title}: a product card" },
});
```

Plugins passed per request stay in that request, so one customer's templates never reach another.
