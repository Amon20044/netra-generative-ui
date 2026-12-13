---
title: Local rules
description: Skip the model when you already know the data and the layout.
---
The `enabled` list controls both the prompt and validation. `resolve` runs your rules first. The first rule that returns a string wins, at no model cost.

```ts
import { createOpenUICatalogue } from "netra-engine/openui";

const kit = createOpenUICatalogue({ enabled: ["Note", "Bars"] });

const result = await kit.resolve([2, 4, 8], {
  rules: [
    (values) =>
      values.length
        ? 'root = Lesson("Wait",[a])\na = Bars("Delay","Retry",' + JSON.stringify(values) + ',"s")'
        : undefined,
  ],
  model: false,
});

if (result?.frame.lesson) render(result.frame.lesson);
```

`result.via` is `rule` or `model`. A miss returns `null` when the model is off. To fall back to a model, pass `model: async (input, prompt) => source`.

Invalid rule output reports errors. It does not silently call a model.

For the shortest path, render `LessonBlock` directly with props you validated yourself.
