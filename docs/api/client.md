---
title: netra-engine/client
description: The React hook, the chat component and the views.
---
## useArtifactStream

| Option | Default |
|---|---|
| `endpoint` | your route |
| `runEndpoint` | off |
| `body`, `headers` | extra request data |
| `initialMessages`, `initialArtifacts` | restore a conversation |
| `onError` | called on failure |
| `quietAfterMs` | `20000` |
| `idleTimeoutMs` | `45000` |
| `stallTimeoutMs` | `200000` |
| `visualReview`, `componentLibrary`, `canvasRef` | advanced |

It returns `messages`, `artifacts`, `status`, `quiet`, `mode`, `error`, `sendMessage(text, overrides)`, `retry`, `stop`, `reset`, `plan`, `review`, `reviews`, `stages`, `templates`, `instantiate`, `rerender`, `run` and `runCommand`.

`status` is `idle`, `submitted`, `streaming`, `done` or `error`.

## ArtifactChat

A complete chat. It takes every hook option plus `placeholder`, `emptyState`, `cardProps`, `className` and `starterPrompts`. Pass `starterPrompts={[]}` to hide the starter chips.

## Views

- `ArtifactMessage` draws one message.
- `HtmlArtifactCard`, `HtmlArtifactPreview`, `HtmlArtifactModal`, `HtmlArtifactToolbar` and `HtmlArtifactCodeView` show one artifact.
- `MarkdownMessage` draws the built in Markdown.
- `RunWorkspaceView` and `AgentTrailView` show what a run is doing.
- `ArtifactBoundary` keeps a failing view from breaking the page.

## All exports

<!-- exports:client -->
