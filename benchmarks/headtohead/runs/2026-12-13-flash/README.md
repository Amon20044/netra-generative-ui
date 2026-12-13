# Run 2026-12-13: DeepSeek V4.1 Flash

One live run of the head-to-head harness on a single model. Four output formats, the same 8 prompts, one call each. 32 calls, all returned, total provider cost 0.067 USD.

## Setup

| | |
|---|---|
| Model | `deepseek-v4.1-flash` through the OpenCode Go endpoint |
| Thinking | Netra's automatic thinking level. Its planner (`effortForPlan`) picked **Instant** for all 8 prompts, which sends `reasoning_effort: "none"`. Every other format got the same setting, so all 32 calls ran without reasoning. |
| Request | `max_tokens` 12000, no temperature sent (provider default), streaming on |
| Prompts | 2d-01 flight tracker, 2d-02 loan calculator with chart, 2d-04 habit tracker, 2d-05 dashboard, 2d-07 sign-up form, 2d-09 comparison table, 2d-12 timeline, 2d-14 quiz |
| Formats | Netra (`netra-engine` 0.3.0-beta.0), json-render 0.23.2 with the shadcn catalog, OpenUI Lang 1.1.1, plain HTML as a control |
| System prompts | each framework's own generator. Netra's comes from `buildFlowPrompt` with the app's planner, so it changes per prompt. |
| Rendering | Chrome, 360 px wide, network blocked. Netra blocks are drawn by the package's own `renderUi` and template registry. |
| Machine | one laptop, 10 cores, 1-minute load 3.0 to 5.4 during the calls |

## Results

Medians over the 8 prompts, with min and max in the full table at [results/summary.md](results/summary.md).

| Format | Calls ok | Valid (own validator) | Rendered in Chrome | Time to first token | Time to first drawable UI | Total time | Output tokens | Median cost per call |
|---|---|---|---|---|---|---|---|---|
| Netra | 8/8 | **8/8** | 7/8 | 2.5 s | 8.7 s | 18.3 s | 1,664 | 0.0023 USD |
| json-render (shadcn) | 8/8 | 7/8 | 8/8 | 2.2 s | 2.9 s | 17.4 s | 1,812 | 0.0020 USD |
| OpenUI Lang | 8/8 | 6/8 | 8/8 | 2.1 s | **2.1 s** | **8.1 s** | **632** | 0.0018 USD |
| Plain HTML (control) | 8/8 | n/a | 8/8 | 1.6 s | 13.6 s | 27.5 s | 3,266 | 0.0020 USD |

![Validity per format](charts/validity.svg)

![Time to first drawable UI](charts/first-renderable.svg)

![Output tokens](charts/output-tokens.svg)

## What this says

- **Netra was the only format with every output valid.** 8 of 8 passed its own validator. json-render failed 1 and OpenUI Lang failed 2. In the OpenUI renders the console reported the reasons: an unknown function (`@MonthlyPayment`) and a value outside an allowed list.
- **Netra was slower to show its first piece of UI.** The median was 8.7 s, against 2.9 s for json-render and 2.1 s for OpenUI Lang. Netra's answers open with a sentence of prose before the first block, and its first block is often a full layout that is only drawable once its JSON closes. This is the main thing to improve.
- **OpenUI Lang was the most compact.** Its median answer was 632 tokens and finished in 8.1 s. Netra and json-render wrote about 1,700 to 1,800 tokens. Plain HTML wrote about twice that and took the longest.
- **One Netra render failed.** On the sign-up form (2d-07) the model wrote its own script with a syntax error, and Chrome stopped at it. The JSON blocks in that answer were valid. Netra runs model-written scripts inside a sandboxed frame, so a broken script breaks that frame only.
- **Cost was close.** Medians ranged from 0.0018 to 0.0023 USD per call.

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

The live step needs `OPENCODE_API_KEY`. The other steps run offline on the saved records.
