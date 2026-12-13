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

`netraPromptFor(question)` returns the prompt with 3D and diagram instructions removed when the question does not call for them, which saves tokens.

```ts
import { netraPromptFor } from "netra-engine/openui";
```
