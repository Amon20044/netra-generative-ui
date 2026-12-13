---
title: Icons
description: Use any Lucide icon, or register your own SVGs.
---
Icons come from Lucide by name. To use your own, register them once.

```ts
import { registerIcons } from "netra-engine/icons";

const { added, skipped } = registerIcons({
  "acme-logo": {
    svg: '<svg viewBox="0 0 24 24"><path d="M4 20 12 4l8 16z"/></svg>',
    description: "Acme company logo",
  },
});
```

A value can be the SVG string or `{ svg, description?, tags?, keepColors? }`. Then use the name anywhere an icon is accepted.

```json
{ "type": "Icon", "name": "acme-logo" }
```

In custom HTML, write `<span data-icon="acme-logo"></span>`. The model is told the name and description, so a good description helps it choose.

## Colors

By default every color in your SVG becomes `currentColor`, so the theme decides. Set `keepColors: true` for a logo that must keep its own colors.

## Safety and limits

Scripts, `foreignObject`, images, animation elements, event handlers and outside links are removed. Each SVG can be up to 24 KB and you can register up to 500. `skipped` lists what was rejected and why.

`prepareSvgIcon` and `iconSetFromSvgs` do the same work for one icon or a whole set.

Register icons in every place that renders them. That usually means the server and the browser.
