---
title: Streaming parser
description: Separate Markdown, structured UI, templates and HTML in a stream you already own. This entry point works without React, a DOM or a hosted service.
---
## Parse a complete answer

```ts
import { parseFlow } from "netra-engine/parser";

const reply = 'Results\n<netra-ui title="Sales">' +
  '{"rows":[["January",1000]],"type":"Table"}' +
  '</netra-ui>';
const parts = parseFlow(reply);
// parts[0] is Markdown. parts[1].attrs?.use is "ui".
```

For this table the renderer can derive column names. Provide a `columns` array when you know what each value means. The parser checks the component and its required data before adding a missing `use="ui"`.

## Read a stream

Use one parser per answer. Feed decoded text chunks in order and call `flush()` once at the end. When reading bytes, use `TextDecoderStream` so split Unicode characters survive decoding.

```ts
import { StreamingFlowParser, type FlowEvent } from "netra-engine/parser";

export async function* blocks(source: AsyncIterable<string>): AsyncGenerator<FlowEvent> {
  const parser = new StreamingFlowParser({
    onDiagnostic({ code, start, end, action }) {
      console.info({ code, start, end, action });
    },
  });
  for await (const chunk of source) yield* parser.feed(chunk);
  yield* parser.flush();
}
```

| Event | What your client should do |
|---|---|
| text | Append the Markdown delta to the current text run. |
| open | Reserve one block, using its attributes to select the renderer. |
| body | Append the delta to that block. Keep the same component identity. |
| close | Finalize the block. Remove its preview if discarded is true. |

An explicit renderer can open immediately. For ambiguous JSON the parser waits for a structural boundary. A closing tag inside a quoted JSON string stays part of that string.

## Decide what to recover

Fenced code, unrecognized data and ordinary JSON stay text. For a response that must be literal JSON, use `recoverBare: false`. To recognize custom components, pass the same `catalog` you use with [Netra UI](/docs/ui/catalogue).

The optional `flowParser` server setting accepts these options. By default the parser retains up to 32 diagnostics. Offsets are UTF-16 code units. The diagnostic callback omits the model output.

| Option | Default | Controls |
|---|---|---|
| maxJsonChars | 1048576 | Size of one JSON candidate |
| maxDepth | 64 | Nested objects and arrays |
| maxTagChars | 16384 | Size of a pending tag |
| maxDiagnostics | 32 | Number of retained diagnostics |

Treat text as text, never as raw HTML. Keep sandboxing and application-level action checks enabled. The parser can recognize a component, but your application must authorize any request or mutation. See [security](/docs/ui/security).
