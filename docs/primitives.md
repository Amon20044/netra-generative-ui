---
title: Writing good lessons
description: Put the takeaway first and place each visual beside its claim.
---
Use a line for change over time, bars for comparisons and a table for exact values.

```demo primitives
```

```txt
root = Lesson("Retry delays",[a,b,c,d])
a = Note("Wait twice as long between attempts until the cap.")
b = Bars("Wait","Retry",[1,2,4,8,16,30],"s")
c = Heading("After the last attempt")
d = Grid("Outcomes",[["Success","Show the result"],["Timeout","Offer a retry"]])
```

`netraPromptFor({ scene3d, series, diagram, meshEdits })` returns the prompt with only the sections you ask for, which saves tokens. Your router decides which sections a turn needs. Called with no argument, or with a question string, it returns the full prompt: the engine never guesses from the wording.

```ts
import { netraPromptFor } from "netra-engine/openui";
```
