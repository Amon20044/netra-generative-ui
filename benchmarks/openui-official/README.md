# OpenUI's official benchmark, with a Netra column

OpenUI publishes a token benchmark in [thesysdev/openui `benchmarks/`](https://github.com/thesysdev/openui/tree/main/benchmarks) (MIT). It has seven scenarios: a table, a chart with a metric, a contact form, an analytics dashboard, a pricing page, a settings panel and a product page. Each one is written in OpenUI Lang, YAML, Vercel JSON-Render and Thesys C1 JSON, and the tokens are counted with tiktoken.

This folder runs that benchmark as published and adds Netra. It has two tracks.

- **Offline.** OpenUI's own committed samples, converted to Netra tuples, counted with the same tokenizer, then validated and rendered.
- **Live.** OpenUI's seven prompts sent to one model, once with OpenUI's official system prompt and once with each Netra prompt, then scored the same way.

Netra version: `netra-engine` 0.3.1. OpenUI files are from commit `143a406330344833004fd14a5a574d0c7574ad5d` and sit unchanged in `vendor/` with their license.

## Offline: OpenUI's samples, counted their way

Tokens are counted with tiktoken `encoding_for_model("gpt-5")`, the counter OpenUI's `run-benchmark.ts` uses. The YAML, Vercel and C1 columns are OpenUI's own files. Our Vercel and OpenUI totals match the numbers in their README exactly.

| Scenario | YAML | Vercel JSON-Render | Thesys C1 JSON | OpenUI Lang | Netra | Netra vs OpenUI | Netra vs Vercel |
|---|---:|---:|---:|---:|---:|---:|---:|
| simple-table | 317 | 340 | 322 | 148 | 108 | -27.0% | -68.2% |
| chart-with-data | 465 | 520 | 498 | 231 | 138 | -40.3% | -73.5% |
| contact-form | 763 | 893 | 824 | 294 | 232 | -21.1% | -74.0% |
| dashboard | 2129 | 2247 | 2182 | 1226 | 624 | -49.1% | -72.2% |
| pricing-page | 2231 | 2487 | 2285 | 1195 | 795 | -33.5% | -68.0% |
| settings-panel | 1078 | 1244 | 1195 | 540 | 296 | -45.2% | -76.2% |
| e-commerce-product | 2146 | 2449 | 2344 | 1166 | 847 | -27.4% | -65.4% |
| **Total** | **9129** | **10180** | **9650** | **4800** | **3040** | **-36.7%** | **-70.1%** |

At OpenUI's assumed 60 tokens per second, all seven take 50.7 s in Netra, 80.0 s in OpenUI Lang and 169.7 s in Vercel JSON-Render.

### Every Netra file was checked, not just counted

| Scenario | Valid | Rendered | Components | Visible content | Behaviour |
|---|---|---|---:|---:|---:|
| simple-table | yes | yes | 3 | 25/25 | 0/0 |
| chart-with-data | yes | yes | 8 | 23/23 | 0/0 |
| contact-form | yes | yes | 3 | 18/18 | 24/24 |
| dashboard | yes | yes | 18 | 128/128 | 0/0 |
| pricing-page | yes | yes | 38 | 114/114 | 6/6 |
| settings-panel | yes | yes | 12 | 26/26 | 15/15 |
| e-commerce-product | yes | yes | 37 | 62/62 | 24/24 |
| **All 7** | **7/7** | **7/7** | 119 | **396/396 (100%)** | **69/69 (100%)** |

- **Valid** means `checkUiTuples` finds no unknown component, no wrong argument and no missing required field, including inside each tab.
- **Rendered** means `renderUi` returns markup.
- **Visible content** lists every string and number a person would see in OpenUI's version: titles, labels, cells, chart labels and values, placeholders, alt text and button labels. Each one must appear in Netra's rendered page.
- **Behaviour** covers what the UI does: field names, validation rules (required, email, minLength), input types, textarea rows, select and radio values, default and checked states, button actions and image sources. Each one must appear in Netra's markup.

### What the converter carries and what it leaves out

`to-netra.mjs` turns each OpenUI AST into Netra tuples. It does not hand-tune them.

- **Carried.** Stack gap and alignment become Stack, Row or Grid arguments (OpenUI's `s`, `m` and `l` are Netra's `sm`, `md` and `lg`), so Netra pays for its spacing too. A wrapping row becomes a Grid. Charts keep their axis titles, and forms keep names, rules, placeholders, rows and extra buttons.
- **Folded.** A KPI card made of a small label, a big value and a small note becomes one `Stat`. A CardHeader becomes the Card's title and description.
- **Left out.** 20 style props across the seven files have no Netra equivalent and are listed in `results/results.json` under `droppedStyleProps`:
  - 6 align values on rows that became Grids
  - `variant="clear"` on 4 Markdown blocks and 1 Card
  - `variant="sunk"` on 2 switch groups
  - `value="enabled"` on 4 switches (Netra's switches submit `on`)
  - the name of 2 forms
  - 1 tag size

  None of them is text a person reads, and none is checked as behaviour.

OpenUI's product page links one Unsplash photo (`photo-1528701800489`) that now returns 404. Netra's carousel shows a placeholder for it, and its alt text and caption still render.

## Live: OpenUI's prompts on one model

The prompts are copied verbatim from OpenUI's `generate-samples.ts`. Each prompt ran once per format.

| Setting | Value |
|---|---|
| Model | DeepSeek V4.1 Flash (`deepseek-v4.1-flash`) through OpenCode Go |
| Temperature | 0, as OpenUI's generator uses |
| Reasoning | `reasoning_effort: "none"`. Netra's automatic thinking (`effortForPlan`) picked Instant for all seven prompts, and OpenUI got the same setting. |
| Max tokens | 12,000 |
| Token count | tiktoken `gpt-5` on the raw answer |

Three formats were compared:

- **OpenUI Lang** uses OpenUI's committed `system-prompt.txt`, unchanged.
- **Netra component prompt** uses `buildUiOnlyPrompt()`, which asks for one UI block and no prose. It is the counterpart of OpenUI's library prompt.
- **Netra chat prompt** uses `buildFlowPrompt()` as the Netra app builds it. It writes prose, follow-up chips and sometimes custom HTML around the UI.

Each answer is read by its own parser. OpenUI goes through `createParser` from `@openuidev/react-lang` 1.1.1. Netra goes through the path the app uses:

1. `parseFlow` splits the blocks.
2. `parseBlockJson` recovers each body.
3. `checkUiTuples` validates the result, including the components inside each tab. It reads a tab's contents from the Tabs signature, not from a rule written for Tabs.
4. `renderUi` draws it.

A block that is HTML, or an object for a named layout (follow-up chips, a quiz), has no schema to check it against. An answer holding one is marked not checked instead of valid, and an HTML block is not counted as rendered because it is not drawn here.

"Asked-for items" is a checklist of what each prompt names, 44 items in all. It lives in `live-eval.mjs`. For the contact form it is Name, Email, Phone, a select, Subject, a textarea, Message, Submit and Cancel.

| Format | Valid | Rendered | Asked-for items | Output tokens | Median first token | Median total time |
|---|---|---|---|---:|---:|---:|
| OpenUI Lang (official prompt) | 7/7 | not rendered here | 44/44 (100%) | 3,546 | 1.7 s | 7.4 s |
| **Netra (component prompt)** | **7/7** | **7/7** | **44/44 (100%)** | **2,436** | **1.3 s** | **4.3 s** |
| Netra (chat prompt) | not checked (HTML or layout blocks) | 1/1 drawn, 6 not drawn here (HTML or layout blocks) | 44/44 (100%) | 13,010 | 2.3 s | 21.0 s |

| Prompt | OpenUI Lang | Netra component prompt | Netra chat prompt |
|---|---|---|---|
| simple-table | 147 tok, 6/6 | 123 tok, 6/6 | 360 tok, 6/6 |
| chart-with-data | 226 tok, 4/4 | 131 tok, 4/4 | 376 tok, 4/4 |
| contact-form | 330 tok, 9/9 | 182 tok, 9/9 | 2254 tok, 9/9 |
| dashboard | 1118 tok, 7/7 | 618 tok, 7/7 | 4606 tok, 7/7 |
| pricing-page | 642 tok, 4/4 | 458 tok, 4/4 | 723 tok, 4/4 |
| settings-panel | 505 tok, 8/8 | 309 tok, 8/8 | 2514 tok, 8/8 |
| e-commerce-product | 578 tok, 6/6 | 615 tok, 6/6 | 2177 tok, 6/6 |

With the component prompt, Netra used 31% fewer output tokens than OpenUI Lang and finished in a median 4.3 s against 7.4 s. Every answer was valid, rendered and had everything the prompt asked for.

The chat prompt is a different product. It explains, suggests follow-ups and sometimes writes a custom HTML block, so it used about 3.7 times OpenUI's tokens and took longer. On the product page it drew the color choice by hand as swatch buttons with `role="radio"` in a `role="radiogroup"`. The checker counts that as a radio group, the same way it already counted `role="switch"` and `role="tab"` in hand-written HTML.

### What changed between the first and second live pass

The first component-prompt pass scored **6/7 valid and 43/44 items** (2,577 tokens). Each miss traced to our own prompt or checker:

- Form's field hint never listed `textarea`, so the contact form's message used a one-line input.
- The Table hint `["Name",{label,format}]` read like a pair per column. On the dashboard the model wrote pairs, then closed a row early.
- The checker counted trailing `null` padding as an extra argument, and it disagreed with the renderer on a Heading level written as `"1"`.

We fixed the hints and made the checker read tuples the way the renderer does. Only the seven component-prompt calls were run again. OpenUI's prompt and answers were not touched. The first-pass answers are kept with the raw outputs.

## Limits

- One model, one run per cell, seven prompts. Timings depend on the provider and the hour.
- The asked-for checklist is ours. It checks presence, not quality. Screenshots were reviewed by eye.
- OpenUI's live answers were validated with OpenUI's parser but not rendered here.
- An earlier version of this table showed the chat prompt as 7/7 valid and 7/7 rendered. That counted readable HTML and layout blocks as valid and HTML as rendered without drawing it. The chat prompt's answers are now marked not checked.
- The offline track measures notation size. The converter decides the Netra layout, not a model.

## Reproduce

```bash
cd benchmarks/openui-official
npm install
npm --prefix ../../packages/netra-engine run build
node run.mjs                  # offline: writes results/summary.md and results/results.json
node live.mjs                 # dry run: lists the calls
node live.mjs --live          # needs OPENCODE_API_KEY in the environment or in .dev.vars
node live-eval.mjs            # writes results/live.md and results/live.json
```

Raw model outputs (`live/raw`) and screenshots (`shots/`) stay out of the public repository. To score raw answers kept elsewhere, set `OPENUI_LIVE_RAW=/path/to/raw` for `live-eval.mjs`. Without raw answers it stops and leaves the committed results as they are.
