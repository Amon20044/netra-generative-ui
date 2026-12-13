---
title: Styling lessons
description: Lessons inherit your font and text color. Override the rest with CSS variables.
---
Load `OPENUI_CSS` once. Try changing the bar color.

```demo design
```

```css
.product .nui-lesson {
  --nui-accent: var(--brand-action, #e49473);
  --nui-bar: var(--chart-series, #83adcc);
  --nui-border: var(--border-muted, #ffffff28);
  font-family: var(--body-font, system-ui);
}

.product .nui-lesson figure {
  padding: 20px;
  border-radius: 16px;
}
```

Give color a text equivalent, keep focus visible and write a caption. Test wrapping at 320px and at 200% zoom. Keep styling in CSS so the model never has to repeat brand instructions.

`Ui` blocks inside a lesson follow the [Netra UI theme](/docs/ui/theming).
