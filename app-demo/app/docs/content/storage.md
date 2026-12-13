---
title: Storage and replay
description: Generate in a queue so a lesson can outlive the browser tab.
---
`netra-engine/openui/queue` keeps runs in a database that speaks the Cloudflare D1 API. Apply `OPENUI_RUN_SCHEMA` in a migration first.

```ts
import { openUIQueue, OPENUI_RUN_SCHEMA } from "netra-engine/openui/queue";

const jobs = openUIQueue(env.DB);

// Producer. Take the owner from your signed in session.
if (await jobs.create(id, owner)) await env.QUEUE.send({ id });

// Consumer. Load the prompt from storage you trust.
await jobs.consume(id, () => openModelStream(id, signal), signal);

// Reader. Renew presence every 5 seconds while connected.
await jobs.presence(id, owner, true);
const page = await jobs.read(id, owner, lastSequence);
if (page) for (const { seq, delta } of page.chunks) receive(seq, delta);
```

Use unique ids. Save the input before you queue it. A claim stops a duplicate delivery from starting a second generation. A crashed worker cannot resume a model halfway through, so add a watchdog that marks abandoned runs as failed.

To replay, read from 0 into a new reader, or from the last sequence into the one you already have. Keep reading while `more` is true. Tell the queue when the reader disconnects. The presence lease lasts 15 seconds.

## Another database

`writeOpenUIRun` takes your own `append` and `finish` functions and ends each run as `complete`, `invalid`, `failed` or `cancelled`.

```ts
import { writeOpenUIRun } from "netra-engine/openui";
```

Keep run and sequence keys unique, separate accounts, set a retention limit and use the same catalogue on both ends.
