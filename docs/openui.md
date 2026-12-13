---
title: OpenUI Lang lessons
description: A compact line format for explanations, with a validator and a React view.
---
A model writes one assignment per line. The reader validates each block against your catalogue and builds a `Lesson` you can render. Nothing in the source is executed.

```demo start
```

## The format

```txt
root = Lesson("Retry delays",[a,b])
a = Note("Wait twice as long between attempts, up to a cap.")
b = Bars("Delay","Retry",[1,2,4,8,16,30],"s")
```

- The first line is `root = Lesson("Title", [a, b, ...])`. Each name is then defined on its own line.
- A lesson has 1 to 12 blocks, at most 32 statements and at most one 3D scene.
- The title is 1 to 120 characters. The whole source is at most 32,768 characters.
- Only static components are accepted. Queries, actions and state are rejected.

## Parse a stream

Use one reader per response. Push text as it arrives and pass `true` with the last piece.

```ts
import { createOpenUICatalogue } from "netra-engine/openui";

const kit = createOpenUICatalogue({ enabled: ["Note", "Line", "Sheet"] });
const reader = kit.reader();

for await (const delta of textStream) {
  const frame = reader.push(delta);
  if (frame.lesson) render(frame.lesson);
}
const last = reader.push("", true);
if (last.errors.length) report(last.errors);
```

`push` returns `{ lesson, pending, errors, complete }`. Errors are reported only on the last push. Pushing after that throws, and so does a source over the size limit.

## When a block is wrong

- A block whose main content is empty is left out quietly.
- A block with bad parameters is skipped and named in `errors`.
- The other valid blocks still render. One broken line does not lose the answer.

## Render it

```tsx
import { LessonView, OPENUI_CSS } from "netra-engine/openui/react";

<>
  <style>{OPENUI_CSS}</style>
  <LessonView lesson={lesson} onAsk={(text) => sendMessage(text)} />
</>
```

Emit `OPENUI_CSS` once per page. Pass `scene` to draw `Assembly`, `Gears` and `Model` blocks, and `extension` to draw your own components. `LessonBlock` draws a single block.


## Next

- [Blocks](/docs/openui/blocks)
- [Local rules](/docs/rules)
- [Your components](/docs/extend)
- [Storage and replay](/docs/storage)
