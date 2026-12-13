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

## Models in the demo app

The [demo](/demo) in this repository uses OpenCode Go, an OpenAI compatible service at `https://opencode.ai/zen/go/v1`. Its default model is `deepseek-v4.1-flash`, and the model picker lists the other Go models plus a few free ones. The list lives in `app/lib/models.ts`.

To run the demo, set `OPENCODE_API_KEY` in `.dev.vars` on your machine, or as a Wrangler secret for a deployment.

## Bring your own key

The demo also lets a visitor use their own key with one of these providers.

| Provider | Id |
|---|---|
| OpenCode Go | `opencode-go` |
| Anthropic | `anthropic` |
| OpenAI | `openai` |
| Google Gemini | `google` |
| DeepSeek | `deepseek` |
| OpenRouter | `openrouter` |
| Groq | `groq` |
| Any OpenAI compatible server | `custom` |
| Any Anthropic compatible server | `custom-anthropic` |

The provider list is part of the demo app, not the package. Copy the idea from `app/lib/sessions.ts` if you want the same in your product.

> [!WARNING]
> If you accept a custom base URL from users, check it on the server before you call it. Otherwise your server can be asked to reach addresses inside your own network.

## Choosing a model

Answers that use predefined UI are short, so small fast models do well. Custom HTML and 3D scenes need more output and a stronger model. The [benchmarks folder](https://github.com/Amon20044/netra-generative-ui/tree/main/benchmarks) holds the scripts you can run against your own models.
