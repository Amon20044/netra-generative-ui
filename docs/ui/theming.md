---
title: Theming
description: The kit follows your page. Pass a theme only when you want your own colors.
---
With no theme, the kit reads the page's `color-scheme` and switches between light and dark on its own. There is no switcher to build. Set `color-scheme` on your root element so the browser knows which one you use.

```css
:root { color-scheme: dark; }
```

## Pass your brand

```tsx
import { NetraUi } from "netra-engine/ui/react";

const theme = {
  colorScheme: "dark" as const,
  primary: "#e7754a",
  surface: "#151516",
  fontFamily: "Inter, system-ui, sans-serif",
  palette: ["#e7754a", "#6aa5e8", "#82d7ca"],
  tokens: { "--good": "#4fc38a", "--bad": "#f07167" },
};

<NetraUi spec={spec} theme={theme} />
```

| Theme field | CSS variable |
|---|---|
| `colorScheme` | `color-scheme` |
| `background`, `foreground` | `--nx-bg`, `--nx-fg` |
| `primary`, `accent` | `--nx-primary`, `--nx-info` |
| `muted`, `border`, `surface` | `--nx-muted`, `--nx-border`, `--nx-surface` |
| `fontFamily` | `--nx-font` |
| `palette` | `--palette-1` to `--palette-8` |
| `tokens` | Any custom property, such as `--good`, `--warn`, `--bad`, `--info` |

Values that contain `;`, braces, angle brackets, `url(`, `expression` or `@import` are ignored.

You can set the same variables in your own CSS instead. `themeVars(theme)` returns them as an object and `themeCss(theme, ".answer")` returns a CSS rule.

`NETRA_THEMES.dark` and `NETRA_THEMES.light` are ready made themes you can use or spread.

```ts
import { NETRA_THEMES, themeCss, themeVars } from "netra-engine/ui";
```

The same theme object themes artifact frames through the `theme` prop of `HtmlArtifactCard` and `HtmlArtifactPreview`.

## Fade cropped illustrations

Use an edge fade when a waveform or illustration continues beyond its frame. Leave complete objects, closed paths, labels and meaningful endpoints sharp.

```ui
{
  "type": "Stat",
  "label": "Illustrative pulse",
  "value": "69 bpm",
  "trend": [2,2,3,2,2,1,8,0,2,2,3,2,2,1,8,0,2,2,3,2,2],
  "edgeFade": { "direction": "x", "size": 22, "blur": 1.5, "opacity": 0.85 }
}
```

On Stat, Image and Lab, set `edgeFade` to `x` for both sides or `y` for the top and bottom. For one edge choose `left`, `right`, `top` or `bottom`. The object form sets the width in percent (0–45), blur in pixels (0–6) and opacity (0–1). Captions and controls stay outside the mask.

In the HTML sandbox, wrap just the artwork in `<div class="nx-edge" data-edge="x">`. For your own page, import `EDGE_FADE_CSS` from `netra-engine/styles` once.
