# Run 2026-12-13: DeepSeek V4.1 Flash

One live run of the head-to-head harness on a single model. Five output formats, the same 8 prompts, one call each. 40 calls, all returned, total provider cost 0.075 USD. The first 32 calls (four formats) ran on 2026-12-13. The Netra component prompt was added on 2026-12-14 with 8 more calls. The other formats' prompts were checked unchanged before those calls were sent.

## Setup

| | |
|---|---|
| Model | `deepseek-v4.1-flash` through the OpenCode Go endpoint |
| Thinking | Netra's automatic thinking level. Its planner (`effortForPlan`) picked **Instant** for all 8 prompts, which sends `reasoning_effort: "none"`. Every other format got the same setting, so all 40 calls ran without reasoning. |
| Request | `max_tokens` 12000, no temperature sent (provider default), streaming on |
| Prompts | 2d-01 flight tracker, 2d-02 loan calculator with chart, 2d-04 habit tracker, 2d-05 dashboard, 2d-07 sign-up form, 2d-09 comparison table, 2d-12 timeline, 2d-14 quiz |
| Formats | Netra chat pipeline and Netra component prompt (`netra-engine` built from this repository), json-render 0.23.2 with the shadcn catalog, OpenUI Lang 1.1.1, plain HTML as a control |
| System prompts | each framework's own generator. Netra's chat prompt comes from `buildFlowPrompt` with the app's planner, so it changes per prompt. Netra's component prompt is `buildUiOnlyPrompt`, the component catalogue with no chat rules, the like-for-like counterpart of the other frameworks' prompts. |
| Rendering | Chrome, 360 px wide, network blocked. Each page settles before its screenshot: the step waits for finite CSS animations to finish (up to 5 s) and then 300 ms. Netra blocks are drawn by the package's own `renderUi` and template registry. |
| Machine | one laptop, 10 cores, 1-minute load 1.6 to 5.4 during the calls |

## Results

Medians over the 8 prompts, with min and max in the full table at [results/summary.md](results/summary.md).

| Format | Calls ok | Valid (strict check) | Rendered in Chrome | First token | First drawable UI | Total time | Output tokens | Checklist | Median cost per call |
|---|---|---|---|---|---|---|---|---|---|
| Netra, component prompt | 8/8 | 4/8 | 8/8 | 1.7 s | **2.0 s** | **5.8 s** | **353** | 34.5/38 | **0.0009 USD** |
| OpenUI Lang | 8/8 | 6/8 | 8/8 | 2.1 s | 2.1 s | 8.1 s | 632 | 34/38 | 0.0018 USD |
| json-render (shadcn) | 8/8 | **7/8** | 8/8 | 2.2 s | 2.9 s | 17.4 s | 1,812 | 31.5/38 | 0.0020 USD |
| Netra, chat pipeline | 8/8 | not checked | 7/8 | 2.5 s | 7.6 s | 18.3 s | 1,664 | 34/38 | 0.0023 USD |
| Plain HTML (control) | 8/8 | not checked | 8/8 | **1.6 s** | 13.6 s | 27.5 s | 3,266 | **37.5/38** | 0.0020 USD |

![Validity per format](charts/validity.svg)

![Time to first drawable UI](charts/first-renderable.svg)

![Output tokens](charts/output-tokens.svg)

## What this says

- **Netra's component prompt was the fastest and the most compact, and the least often valid.** It wrote a median of 353 tokens and finished in 5.8 s. Its first UI was drawable at 2.0 s, level with OpenUI Lang. But only 4 of its 8 answers passed the engine's strict signature check. The model wrote a chart with a label where its numbers belong (2d-02), a trend as a quoted string (2d-04), a muted tone in the size slot (2d-07), and a card holding an unknown component with its chart data spread over the card's own arguments (2d-05). The renderer is forgiving, so all 8 still drew, but the 2d-02 chart and the 2d-05 chart did not appear.
- **json-render was the most often valid**, 7 of 8. Its failure was a spec element set to null (2d-07). OpenUI Lang failed 2: prop errors on the flight tracker and the loan calculator.
- **Plain HTML had the most of what was asked**, 37.5 of 38 checklist points, and was the slowest to draw and to finish. It has no validator, so its validity is not scored.
- **Netra's chat pipeline was slow to draw.** It opens with prose and its blocks are mostly HTML and named layouts, which have no schema to check them against, so its validity is not scored. One page failed to render: on the sign-up form (2d-07) the model wrote a script with a syntax error, and Chrome stopped at it inside the sandboxed frame.
- **Cost was low everywhere.** Medians ran from 0.0009 to 0.0023 USD per call.

## Checklists

Each prompt's items are taken from its own words and listed in [../../checklists.json](../../checklists.json): 38 items over 8 prompts. Each settled page was graded item by item. 1 means present and right, 0.5 present but wrong, hidden or hard to read, 0 missing. Behaviour after a click was not graded. The grader was Claude Opus 5.5, which saw the formats side by side, so the grading is **not blind**. Every score and note is in [results/grades.json](results/grades.json).

## Package size

Minimal bundle of each renderer, gzipped, measured offline.

| Package | Version | gzip |
|---|---|---|
| ag-ui core (protocol only) | 1.0.5 | 3.6 KB |
| A2UI React | 0.15.0 | 86 KB |
| mcp-ui client | 7.1.1 | 111 KB |
| json-render React | 0.23.2 | 116 KB |
| OpenUI Lang React | 1.1.1 | 130 KB |
| MCP Apps (ext-apps) | 2.0.4 | 152 KB |
| CopilotKit A2UI renderer | 1.90.0 | 190 KB |
| netra-engine flow runtime | 0.3.0-beta.0 | 235 KB |
| Tambo React | 1.4.0 | 502 KB |
| Hashbrown React | 0.8.3 | 722 KB |

Netra's bundle carries the streaming parser, the 78 component catalogue, the chart and flowchart engines and the sandboxed frame. The others ship a renderer and expect you to bring components.

## How each format is read

- **Valid** is each framework's own validator. For Netra it is the engine's signature checker (`checkUiTuples`) on blocks written as component tuples. Netra blocks that are HTML or named-layout objects have no schema, so an answer holding one is not checked (null) rather than passed on a weaker test.
- **First drawable UI** is replayed from the recorded chunk times with each framework's own streaming parser. For Netra that is the engine's `ProgressiveUi` while a block streams, and `parseBlockJson` once it closes, the same readers the app uses.

## Engine changes found by this run

The run found two problems in Netra. Both are fixed in the engine, and both are reflected here only where stated.

- **The progressive reader missed children written as one list** (`["Stack", null, "start", [[...], [...]]]`) and roots wrapped in a list (`[["Stack", ...]]`). It now shows each child as it closes, and it takes its list of containers from the component catalogue instead of a fixed list. The first-drawable times above are replayed with the fixed reader. Before the fix, the component prompt's median was 4.6 s, and only 2% of streamed prefixes were drawable (now 90%). This was found and checked on these same 8 prompts.
- **Radio groups pre-selected their first option**, so the quiz (2d-14) showed an answer for every question before the person chose. A choice now starts empty unless a live formula on the form reads it. The screenshots and checklist grades are from before this fix and still count it against Netra.

## Limits

- n = 8 prompts, one run each, one model. Read it as one run, not a ranking.
- Times are network times from one machine. They change with the provider's load and are not comparable across runs.
- Validity means each framework's own validator. The formats constrain different things, so the same word measures different checks.
- Visual quality is not scored. json-render pages look plainer than shadcn defaults because its Tailwind build here is partial.

## Reproduce

```bash
cd benchmarks/headtohead
H2H_RUN=2026-12-13-flash H2H_MODELS=deepseek-v4.1-flash node scripts/live.mjs --live
H2H_RUN=2026-12-13-flash node scripts/evaluate.mjs
H2H_RUN=2026-12-13-flash node scripts/render.mjs
H2H_RUN=2026-12-13-flash node scripts/aggregate.mjs
H2H_RUN=2026-12-13-flash node scripts/charts.mjs
```

The live step needs `OPENCODE_API_KEY`. The other steps run offline on the saved records. Raw model outputs are not in this repository. To rerun the offline steps on a copy kept elsewhere, set `H2H_RAW=/path/to/raw`.
