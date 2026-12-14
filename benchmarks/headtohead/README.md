# Generative-UI head-to-head (headtohead)

**Latest run: [runs/2026-12-13-flash](runs/2026-12-13-flash/README.md)**, DeepSeek V4.1 Flash, five formats, 40 calls. It feeds the 2D board of the [leaderboard](../leaderboard/LEADERBOARD.md). The `results/` and `charts/` folders below hold the first run from 2026-11-22 on three models.

Raw model outputs and screenshots are kept out of this repository. The prompts, scripts, per-record metrics and summaries are all here, so every number can be traced and the run repeated.

A local, reproducible comparison of generative-UI output formats, run against Netra's flow HTML on the same models,
prompts and token cap. Small n: read the numbers as one run, not as a ranking. Nothing here is called "best".

Scope: this folder only. Nothing outside `benchmarks/headtohead/` was written. `netra-artifacts` was not built or
modified; the repo's `packages/netra-engine/dist` was read only.

## What was measured, and what was not

| Format | Source | Generation test | Offline | Render (Chrome, 360 px) |
|---|---|---|---|---|
| Netra flow HTML (chat pipeline, `netra-flow`) | `buildFlowPrompt` + `planByRules` (app's arguments), `StreamingFlowParser`, `parseFlow`, `buildSrcDoc` | yes | yes | HTML `<netra-ui>` blocks only (see caveats) |
| Netra component prompt (`netra-ui`, added 2026-12-14) | `buildUiOnlyPrompt`: the component catalogue with no chat rules, the counterpart of the other frameworks' prompts. Read with `ProgressiveUi` while streaming and `parseBlockJson` at commit, checked with `checkUiTuples` | yes | yes | `renderUi`, like the chat pipeline's JSON blocks |
| json-render (Vercel) | `@json-render/core` `catalog.prompt()` with the official `@json-render/shadcn` catalog | yes | yes | React `Renderer` + shadcn components |
| OpenUI Lang (Thesys) | `openuiLibrary.prompt(openuiPromptOptions)` from `@openuidev/react-ui/genui-lib` | yes | yes | React `Renderer` + default library |
| Plain HTML (control) | one neutral sentence written here (`scripts/build-prompts.mjs`); no framework | yes | n/a | the fenced HTML from the output |
| A2UI (`@a2ui/web_core`, `@a2ui/react`) | protocol JSON schemas only | **excluded**: no prompt generator | bundle, package size | not run |
| CopilotKit A2UI renderer | A2UI renderer | **excluded**: renders A2UI, which has no generator here | bundle, size | not run |
| Hashbrown (`@hashbrownai/core`, `react`) | no prompt generator in the packages (schema is sent as a structured-output contract) | **excluded**: needs its own structured-output path, not a prompt | bundle, size | not run |
| Tambo (`@tambo-ai/react`) | client SDK; the prompt is built by the Tambo service/server | **excluded**: no client-side prompt generator | bundle, size | not run |
| AG-UI (`@ag-ui/core`) | transport/event protocol, not a UI format | **excluded**: payload/parse only | schema size | n/a |
| MCP Apps (`@modelcontextprotocol/ext-apps`), `@mcp-ui/client` | transport/host | **excluded**: payload only | bundle, size | n/a |

Rule followed: where a framework has no official generator, it is excluded from generation and no prompt was written for it.

## Versions (npm registry checked 2026-11-23; pinned exact in `sandbox/package.json`)

| Package | Version | Licence (registry) |
|---|---|---|
| @json-render/core, @json-render/react, @json-render/shadcn | 0.23.2 | Apache-2.0 (core, react) |
| @a2ui/web_core, @a2ui/react | 0.15.0 | Apache-2.0 |
| @copilotkit/a2ui-renderer | 1.90.0 | MIT |
| @openuidev/react-lang, @openuidev/react-ui | 1.1.1, 0.18.10 | MIT |
| @hashbrownai/core, @hashbrownai/react | 0.8.3 | MIT |
| @tambo-ai/react | 1.4.0 | MIT |
| @ag-ui/core | 1.0.5 | MIT |
| @modelcontextprotocol/ext-apps | 2.0.4 | MIT |
| @mcp-ui/client | 7.1.1 | Apache-2.0 |
| react, react-dom | 19.2.3 | MIT |
| zod | 4.6.7 | MIT |
| tailwindcss, @tailwindcss/node (shadcn classes) | 4.3.5 | MIT |
| Netra artifacts (`packages/netra-engine`) | 0.2.0-beta.1 (repo, read-only) | see repo |

Install notes: `npm install --ignore-scripts --no-audit --no-fund` in `sandbox/`. npm reported two peer conflicts that
were resolved by pinning: `@json-render/react` needs react ^19.2.3, `@modelcontextprotocol/ext-apps` needs zod ^4.2.0.
One warning remains: `@a2ui/react@0.15.0` depends on `@a2ui/markdown-it` which peers `@a2ui/web_core@^0.14.0`, while
0.15.0 is installed (a version mismatch inside A2UI's own packages, recorded, not patched).

## Fairness

- Same models, same 8 prompts (from `benchmarks/prompts/2d.json`: 2d-01 flight tracker, 2d-02 calculator and chart,
  2d-04 habit tracker, 2d-05 dashboard, 2d-07 sign-up form, 2d-09 comparison table, 2d-12 timeline, 2d-14 quiz), one run each.
- Same request for every format: `max_tokens` 12000 and no temperature (provider default). DeepSeek ids also get
  `reasoning_effort: "none"`, as `app/lib/providers.ts` does for the app. Other models get no reasoning setting.
- The system prompt is each framework's own. Netra's varies per prompt because the app's planner varies it; the others are static.
- Free-form HTML and catalog JSON solve different problems: HTML can express anything; a catalog constrains output to
  known components. Validity and renderability therefore measure different things across formats.
- Validity uses each framework's own parser (Netra: `parseFlow` plus JSON parse of JSON-shaped blocks; json-render:
  `compileSpecStream` then `catalog.validate`; OpenUI: `createParser(library.toJSONSchema()).parse`: root present, no prop
  errors, not incomplete). The control has no validator.
- Renderable partial (streaming): json-render, the compiled spec has a string root whose element has a string type;
  OpenUI, `createStreamingParser` returns a non-null root; Netra, an open `<netra-ui>` body holds a complete HTML start
  tag (not style/script) or a balanced JSON object; control, an approximation (a complete common block tag).

## Caveats

- **Load.** The machine's 1-minute load average ranged from 52 to 360 on 10 cores during the live run (from
  `machine` in `results/latest.json`; 77 of 96 records carry it). Network timings (TTFT, total, first renderable, tokens/s) were taken under that load.
  They are indicative, not comparable across runs, and the charts say so.
- **CPU timings.** Parse throughput was measured on the same loaded machine, so every parse number is flagged
  `takenUnderLoad` and is not charted. The threshold rule was load < 2 x cores.
- **Records without load data.** The first 19 live records were made before the load/memory snapshot was added to the
  runner. They are marked `machine.note: "not recorded"`; their load is unknown, not zero.
- **Reasoning tokens.** Some providers count reasoning inside completion tokens (e.g. GPT 6 Luna on OpenUI: 2,038
  reasoning of 2,716 completion). Output-token figures include them where the provider counts them.
- **Costs.** Cost is the provider's `usage.opencode.list_cost`. All 96 records carried it, so none is null. No separate price list was pinned.
- **Netra JSON blocks.** Netra's JSON component blocks (`use="compare"` etc.) need the app's built-in renderer, which is
  app code outside the package. Those records are rendered as null with that reason, not counted as failures.
- **Tailwind.** json-render's shadcn classes were compiled from class-like tokens in the shadcn dist with the installed
  Tailwind compile API. The result is partial (about 14 KB). Layouts are therefore not the shadcn defaults.
- **Visual quality is not measured.** Screenshots were taken 700 ms after load, so animated states can be mid-transition (the Netra flight tracker header looks faded for this reason). The json-render pages look largely unstyled because the Tailwind build is partial, so their look is not representative of shadcn. Only renderability, errors, element counts, controls and overflow are measured.
- **Harness scope.** Rendering used Chrome (channel `chrome`) with all http(s) requests aborted. The page was 360 px wide
  for overflow. Only one viewport is recorded.
- **n = 8 prompts, one run each.** Medians with min-max only. No significance claims.

## Live budget

98 of 120 attempts were used. 96 calls produced a saved record, all with status ok. Two extra attempts had no saved record: one was in flight when a restart killed the process, and one returned a response before a bug in the first restarted run stopped it before the record was written. Both keys were re-attempted and saved. No retry was needed for a network error, and no call timed out.

## Headline (from results/summary.md)

See `results/summary.md` for every table. This first run used an older rule for Netra validity: a block counted as valid when it could be read, with no schema check. The latest run checks component tuples against the engine's signatures and leaves HTML and layout blocks unchecked, so these Netra figures are not comparable with it. Validity is each framework's own validator: Netra 24/24, json-render 23/24, OpenUI Lang 22/24. Netra rendered 16/24 in Chrome because its 8 JSON-only outputs need the app renderer. json-render and OpenUI rendered 24/24, with OpenUI overflowing 360 px in 2 records and json-render none. Figures are medians with min-max over 8 prompts. Timings were taken under load. Provider list cost per call, median (min-max): Netra 0.00200 USD (0.00049-0.00450), json-render 0.00181 (0.00066-0.00489), OpenUI 0.00178 (0.00043-0.00556), control 0.00191 (0.00097-0.00359).

## How to reproduce

```
cd benchmarks/headtohead/sandbox && npm install --ignore-scripts --no-audit --no-fund && cd ..   # pinned packages, no scripts
env -u OPENCODE_API_KEY node scripts/build-prompts.mjs            # official system prompts -> prompts/built.json
env -u OPENCODE_API_KEY node scripts/build-render-bundles.mjs     # React renderer bundles -> bundles/
node scripts/live.mjs                                             # dry run: plans 96 calls, sends nothing
node scripts/live.mjs --live                                      # sends (needs OPENCODE_API_KEY in .dev.vars); resumable
env -u OPENCODE_API_KEY node scripts/bundle-size.mjs              # offline sizes -> results/offline-packages.json
env -u OPENCODE_API_KEY node scripts/evaluate.mjs                 # validity, streaming, parse timing -> results/evaluation.json
env -u OPENCODE_API_KEY node scripts/render.mjs                   # Chrome renders -> results/render.json, screenshots/
node scripts/aggregate.mjs                                        # -> results/latest.json, results/summary.md
node scripts/charts.mjs                                           # -> charts/*.svg
node --test tests/headtohead.test.mjs                             # parser and aggregation tests (no key needed)
```

A tagged run lives in its own folder: set `H2H_RUN=<tag>` on every step (and `H2H_MODELS` to limit the models). `build-prompts.mjs --extend` adds the prompts of a new format to an existing run and leaves the others as they were. Raw outputs are kept out of this repository, so to rerun the offline steps on a copy kept elsewhere set `H2H_RAW=/path/to/raw`.

Scripts that import competitor packages (`build-prompts`, `evaluate`, `render`, `bundle-size`, `build-render-bundles`)
are run with the key unset. The live runner imports no competitor package and reads the built prompts from disk.

## Files

- `scripts/common.mjs` configuration (models, prompt ids, cap, ledger helpers)
- `scripts/build-prompts.mjs` official system prompts; `prompts/built.json`
- `scripts/live.mjs` live runner (ledger, retry rules, raw output saving)
- `scripts/evaluate.mjs` framework validators, streaming renderability, parse timing
- `scripts/render.mjs` Chrome harness; `scripts/build-render-bundles.mjs` renderer bundles
- `scripts/bundle-size.mjs` offline package and bundle sizes
- `scripts/aggregate.mjs` pure aggregation; `scripts/charts.mjs` deterministic SVG charts
- `results/ledger.jsonl` every attempted call, written before sending; `results/latest.json` the records (schema below)
- `results/summary.md` tables; `published.md` cited external numbers, with verification status
- `raw/*.json` every live output with its chunk timeline (written by the live runner, kept out of this repository)

### `results/latest.json` schema

`{ schemaVersion, generatedAt, recordKey: "format|model|promptId", records: [...], groups: [...], offline }`.
One record per format x model x prompt: `format, model, promptId, status, error, attempts, ttftMs, firstRenderableMs,
totalMs, outputTokens, outputTokensSource, inputTokens, reasoningTokens, tokensPerSec {value, source|reason},
costUsd, costSource, outputChars, validity {valid, reason}, renderablePrefixFraction, parse {p50Ms, p95Ms, runs,
takenUnderLoad}|null, render|null, machine {loadavgBefore, cpus, freeMemBefore, loadavgAfter, underLoad}|{note}`.
A `null` always comes with a reason in the same field group or in `validity.reason`.
