# OpenUI Lang for Netra

This optional entry point uses the [OpenUI Lang parser](https://github.com/thesysdev/openui/blob/main/packages/lang-core/README.md). The host draws validated components and owns their state. The core Netra entry point has no dependency on this adapter.

## Quick start from a checkout

Run `npm ci` at the repo root. It builds the workspace. After a source change, run `npm run build:pkg`. In a separate project, install a tarball built with `npm pack --workspace netra-engine` and install `@openuidev/lang-core@^1.3.0` and `zod@^4`. The existing public beta.2 predates this export.

```js
import { createNetraOpenUI, sceneForBlock } from "netra-engine/openui"

const reader = createNetraOpenUI()
reader.push('root = Lesson("Gear ratio", [drive, tip])\n')
const preview = reader.push("drive = Gears(12, 24, 10)\n")
const scene = sceneForBlock(preview.lesson.blocks[0])
console.log(scene.asset, scene.params)
const final = reader.push('tip = Note("Double the driven teeth to halve its speed.")', true)
if (final.errors.length) console.warn(final.errors)
```

## Connect a model

Use `NETRA_OPENUI_PROMPT` as the system instruction. For a text stream, send deltas to one reader per response and finish with `push("", true)`. For a non-streaming model, call `push(text, true)` once. The existing `createModelAdapter` in `netra-engine/server` accepts either shape. Extract only assistant text from provider events. Forward cancellation and handle refusals, transport errors and timeouts before parsing. Never append the full accumulated string as another delta.

```ts
import { createNetraOpenUI, NETRA_OPENUI_PROMPT } from "netra-engine/openui"
import type { GenerateTextStream } from "netra-engine/server"
import type { NetraLesson } from "netra-engine/openui"

export async function lesson(
  generate: GenerateTextStream, question: string, render: (value: NetraLesson) => void,
  signal: AbortSignal
) {
  const reader = createNetraOpenUI()
  const stream = await generate({
    system: NETRA_OPENUI_PROMPT,
    messages: [{ role: "user", content: question }],
    abortSignal: signal
  })
  for await (const delta of stream) {
    signal.throwIfAborted()
    const frame = reader.push(delta)
    if (frame.lesson?.blocks.length) render(frame.lesson)
  }
  const final = reader.push("", true)
  if (final.errors.length || !final.lesson) throw new Error(final.errors.join(" "))
  render(final.lesson)
}
```

Keep the last good frame visible and identify partial output when an error occurs. Debounce rendering and preserve component identity across updates. Catch the length limit and parser exceptions. A successful parse says nothing about whether a factual statement is true.

## Catalogue and limits

Use [OpenUI Lang 1.0](https://www.openui.com/docs/openui-lang/specification) assignments and positional arguments. Each complete line can resolve a forward reference. The final line may omit the newline. This catalogue implements a static subset.

| Component | Arguments and behaviour |
| --- | --- |
| `Lesson` | Title and ordered list of 1–12 blocks. Use `root` as the entry. |
| `Heading` | Section name, up to 120 characters. |
| `Bars`, `Line` | Title, label prefix or matching labels, 1–60 numeric values, unit, optional caption. A prefix like "Retry" adds row numbers. |
| `Grid` | Title and up to 24 pairs of label and explanation. |
| `Flow` | Title, 2–8 pairs of label and description, 1–16 triples of source, destination and transition label, optional "clean" or "sketch". Node numbers start at 1. |
| `Sketch` | Title, up to 40 strokes of 2–64 points each, caption. Coordinates run from [0,0] at top left to [100,60]. |
| `Assembly` | View, projection, 1–48 parts, optional operations and optional guided steps. See below. |
| `Gears` | Driver teeth 8–40, driven teeth 6–40, signed input rpm −60 to 60. Output rpm equals negative input rpm times driver teeth divided by driven teeth. |
| `Model` | One exact asset name from `SCENE3D_ASSETS`. The host can render the normalized result through the Netra 3D viewer. |
| `Note` | Plain text up to 2,000 characters. Render as text. |
| `Sheet` | Column names and equally wide rows of strings, numbers or booleans. At most 12 columns and 100 rows. Read-only. |
| `Series` | Title, labels, 1–5 lines of name and values, unit, optional caption. |
| `Diagram` | Title, mode `"er"` or `"system"`, 2–8 named nodes with details, labelled edges. |
| `Ui` | Predefined UI. A Netra UI tree or layout such as `{type:"Dashboard",...}`. Data only, drawn as native elements. |
| `Custom` | Title, HTML up to 24,000 characters and optional CSS up to 8,000. Code for what no component covers. Always drawn in a sandboxed frame. |

### Empty and broken blocks

A block whose content is empty (no values, no rows, no items, no text) is left out without an error, and so is a `Ui` spec that has nothing to draw. A block with invalid parameters is skipped and reported in `errors`. The valid blocks still commit, so check `errors` and `lesson` separately.

One 3D block per lesson. The adapter limits input to 32,768 UTF-16 code units and checks the parsed statement count against 32. The reader never executes HTML, queries, mutations or actions. `LessonView` runs `Custom` markup only inside a sandboxed iframe without same-origin access. Leave `Custom` out of `enabled` if you want no model code at all. The regular Flow renderer remains available for broader authoring. Do not pass untrusted strings to `innerHTML`.

## Render a known layout without a model

Use `enabled` to reduce both the system instruction and the accepted component set. A rule can return a complete OpenUI string. Return `undefined` for a miss. Pass a model callback only when the host wants generation on a miss. The first matching rule wins, including when its output fails validation.

```tsx
import { createOpenUICatalogue } from "netra-engine/openui"
import { LessonView, OPENUI_CSS } from "netra-engine/openui/react"
import { z } from "zod"

const catalogue = createOpenUICatalogue({
  enabled: ["Note", "Bars"],
  extensions: {
    Capacity: { props: z.object({ percent: z.number().min(0).max(100) }), hint: "Percent used" }
  }
})
const result = await catalogue.resolve([1, 2, 4, 8, 16, 30], {
  rules: [values => values.length
    ? 'root = Lesson("Backoff",[a])\na = Bars("Retry schedule","Retry",' + JSON.stringify(values) + ',"s")'
    : undefined],
  model: false
})
const lesson = result?.frame.lesson
const view = lesson && !result?.frame.errors.length && <>
  <style>{OPENUI_CSS}</style>
  <LessonView lesson={lesson} extension={block => block.name === "Capacity"
    ? <progress aria-label="Capacity" max={100} value={Number(block.data.percent)} />
    : null} />
</>
```

Emit the CSS once and set `--nx-primary` on a parent. Override `--nui-accent` and `--nui-bar` on `.nui-lesson`. Use `LessonBlock` to place individual blocks. Host components own interaction and state. Keep extension schemas JSON-compatible and render only registered names. For model streaming use the same catalogue’s `prompt` and `reader()`. For the default catalogue, `netraPromptFor(question)` leaves out custom assembly instructions for most non-3D questions. This heuristic shortens the prompt. Only `enabled` enforces a component restriction.

## Build a rotating model

```text
root = Lesson("Rotor",[a])
a = Assembly("iso","perspective",[{id:"hub",type:"sphere",size:[0.24],pos:[0,1,0]},{id:"blade",type:"box",size:[0.18,1.6,0.09],pos:[0,1.8,0],anim:{type:"spin",axis:"-z",speed:2,pivot:[0,1,0]}}],[{op:"radial",of:"blade",axis:"z",count:3,center:[0,1,0]}],[])
```

- Pass a `scene` callback to `LessonView` to mount your 3D viewer from `sceneForBlock(block)`. Mount an empty stage as soon as a 3D answer is expected. Feed the same deltas to a per-response `createAssemblyPreview()` callback and the final reader. Display provisional parts as they close. Commit operations and guided steps only after the full reader succeeds. The preview assumes the default Assembly grammar. Disable it when Assembly is disabled.
- Use Y up. Put parents first and give children local positions. Set the pivot in the parent frame. A shaft along Z can spin around `"z"` or `"-z"`. Use `"self"` for the part’s own shaft. Spin speed is radians per second, phase is radians, rest rotation and swing amplitude are degrees. A rigid assembly needs one animated parent or one shared pivot for the repeated blades. Applying both can double the motion.
- Use `axle` with `size:[radius,gauge]` and `pos:[x,surfaceY,z]`. The host places the shaft a radius above the surface and computes wheel spin from optional X velocity. Use `array` or `radial` for repeated parts. Mirror with `{op:"mirror",of:"left",plane:"yz",about:"hub",offset:0}` in the same coordinate frame. Up to 16 operations and eight steps are accepted. Avoid more than 160 expanded parts.
- The repository app includes a live rotor at `/docs/motion`.

## Persist and resume

Use `writeOpenUIRun({source,writer,connected,validate,signal})` in the process that owns generation. Await durable storage inside `writer.append(sequence,delta)` and record terminal state in `writer.finish(status,validation)`. Read by sequence after disconnect. A reader must never initiate a second generation. Browser validation is a rendering optimization. Always validate stored text before use, including when a connected client disappeared without reporting an error.

For D1-compatible storage import `openUIQueue` and `OPENUI_RUN_SCHEMA` from `netra-engine/openui/queue`. Apply the schema once. Call `openUIQueue(db, Date.now, validate)` with the same validator as your catalogue, or omit the last two arguments for the defaults.

1. Authenticate the owner, issue a random run ID, call `create(id,owner)`, then enqueue that ID. Arrange recovery for jobs created but never enqueued.
2. A separate queue consumer calls `consume(id,open,signal)`. Only a successful claim opens the upstream stream. Link cancellation to an explicit stop or deadline.
3. Call `presence(id,owner,true)` more frequently than the 15-second lease while reading. Send false on disconnect. At completion an expired lease selects server validation. A live lease leaves validation to the client.
4. Page through `read(id,owner,after)` from zero, advancing the cursor to the last received sequence. Respect `more`. A host must supply bindings, authorization, retention, cleanup of abandoned claims and a failure policy. A crash after claim leaves a partial run. Duplicate delivery cannot restart it.

## Fast Flow alternative

For standard Netra output use `createDrawingAgent({ modules: "fast" })` or `applyModules(options, MODULE_PRESETS.fast)` from `netra-engine/agent`. This keeps rule checks and disables the model planner, design brief, research, parallel modeler, extra visual pass, model repairs and retries of failed edits. Browser review is configured separately, so leave `visualReview` off. Explicitly set `space` to `"local"` or `"world"` before `parts` when streaming scene JSON. Local offsets compose through parents. World positions keep their authored location.

The local React example is in `app/lab/Lab.tsx` and `app/api/lab/route.ts` in the repository.
