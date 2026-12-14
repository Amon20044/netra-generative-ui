---
title: netra-engine/server
description: Turn a model into a streaming answer route.
---
## createArtifactRoute

Returns a `POST` handler.

| Option | Default | What it does |
|---|---|---|
| `options` | required | Stream options, or `(request, body) => options` |
| `maxBodyChars` | `1000000` | Larger bodies get a 413 |
| `maxMessages` | `60` | Longer conversations get a 400 |
| `allowClientFields` | see below | Fields the browser may set |

The browser may set `mode`, `visuals`, `preferences`, `game`, `stylePreset`, `allowVideoEmbeds`, `allowForms`, `scenes` and `visualSources`. Your server options always win.

## createArtifactStreamResponse

Takes the conversation and returns an event stream `Response`. Use it when you handle the request yourself.

```ts
return createArtifactStreamResponse({
  messages,
  generateTextStream,
  abortSignal: request.signal,
});
```

| Group | Options |
|---|---|
| Model | `generateTextStream`, `generateText`, `modelTimeouts`, `temperature`, `circuitBreaker` |
| Request | `query`, `messages`, `abortSignal` |
| Answer | `mode`, `visuals`, `ensureVisual`, `preferences`, `instructions`, `followUps` |
| Prompts | `system`, `markdownSystemPrompt`, `htmlSystemPrompt` |
| Look | `theme`, `stylePreset`, `styleProfile`, `presentation`, `primitives`, `icons`, `designer` |
| Components | `templates`, `builtins`, `plugins`, `data`, `visualSources` |
| Planning | `smartIntent`, `planner`, `classify`, `search`, `research`, `agents`, `pipeline` |
| Quality | `review`, `retryEdits` |
| 3D | `scene3d`, `review3d`, `parallelScene`, `referenceImages`, `scenes` |
| Safety | `allowScripts`, `allowForms`, `allowInlineStyles`, `allowStyleTags`, `allowSvg`, `allowExternalFonts`, `allowVideoEmbeds`, `allowModuleImports` |
| Other | `game`, `snapshotIntervalMs` |

The TypeScript type `CreateArtifactStreamResponseOptions` documents each one.

## createReviewResponse

Handles a request to review a finished visual or 3D scene. Options include `generateText`, `judgeText`, `sanitize`, `critic`, `maxHtml`, `timeoutMs` and `abortSignal`.

## Helpers

- `createModelAdapter(generate)` builds the model functions. `generate` may return text, a text stream, or an OpenAI, Anthropic, Gemini or Vercel AI SDK stream or response as it is.
- `textOfModelEvent(event)` and `textOfModelResponse(response)` read the answer text from one provider event or one completed response.
- `buildScene3dRule()` returns the 3D scene guide models are given, generated from the installed engine.
- `createSseResponse(producer, init)` streams your own events.
- `buildFlowPrompt` and `buildHtmlArtifactPrompt` return the system prompts, if you call the model yourself.
- `parseFlow` and `StreamingFlowParser` read the [answer format](/docs/answers).

## All exports

<!-- exports:server -->
