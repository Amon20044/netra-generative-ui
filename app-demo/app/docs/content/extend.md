---
title: Your components
description: Register your own OpenUI blocks with a zod schema.
---
Give each component a unique capitalized name. The order of the schema keys defines the positional arguments.

```demo extend
```

```tsx
import { z } from "zod";
import { createOpenUICatalogue } from "netra-engine/openui";
import { LessonView } from "netra-engine/openui/react";

const capacity = z.object({
  label: z.string().min(1).max(48),
  percent: z.number().min(0).max(100),
});

const kit = createOpenUICatalogue({
  enabled: ["Note"],
  extensions: {
    Capacity: { props: capacity, hint: "Storage used in percent, 0 to 100" },
  },
});

const frame = kit.reader().push(
  'root = Lesson("Usage",[a])\na = Capacity("Files",65)',
  true,
);

export function Usage() {
  if (!frame.lesson) return null;
  return (
    <LessonView
      lesson={frame.lesson}
      extension={(block) => {
        if (block.name !== "Capacity") return null;
        const { label, percent } = capacity.parse(block.data);
        return <label>{label} <progress max={100} value={percent} /></label>;
      }}
    />
  );
}
```

The hint is what the model reads, so say what the component is for. Names that match a built-in block, `Lesson` or `Extension` are rejected.

Your app owns event handlers, permissions and loading states. Render strings as text. Never treat a prop as code or as an address to fetch.
