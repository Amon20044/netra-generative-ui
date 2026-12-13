---
title: Models and keys
description: Use any model that streams text, with your key or your user's key.
---
Netra does not call a model on its own. You pass it a function that yields text, so the provider, the key and the bill stay yours.

## The adapter

```ts
import type { GenerateTextStream } from "netra-engine/types";

const generateTextStream: GenerateTextStream = async function* ({
  system, messages, temperature, abortSignal,
}) {
  // Call your provider here and yield text as it arrives.
};
```

`createModelAdapter` from `netra-engine/server` builds a `{ generateTextStream, generateText }` pair from one function. Your function may return the finished text or a stream of text.

```ts
import { createModelAdapter } from "netra-engine/server";

const model = createModelAdapter(({ system, messages, abortSignal }) =>
  callYourProvider({ system, messages, signal: abortSignal }),
);
```

Keep keys on the server. Never send them to the browser or put them in the prompt.

## Use your own model

The local component playground uses sample data and needs no key. For live generation, provide a server-side model adapter. The [quick start](quickstart.md) shows a streaming route using an OpenAI-compatible client. Change its endpoint, model ID and credentials to match your provider. Keep credentials on your server.

If your application accepts user-supplied endpoints, validate destination addresses on the server before making a request.

## Choosing a model

Answers that use predefined UI are short, so small fast models do well. Custom HTML and 3D scenes need more output and a stronger model. The [benchmarks folder](https://github.com/Amon20044/netra-generative-ui/tree/main/benchmarks) holds the scripts you can run against your own models.
