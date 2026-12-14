# Netra leaderboard

One score per entry for generative 2D UI, one for generative 3D, and a combined score for an engine that does both. The scores are built from the results the other benchmarks in this folder have already committed. Nothing here calls a model or reads raw model output.

The current boards are in [LEADERBOARD.md](LEADERBOARD.md), and the same data with every measurement is in [leaderboard.json](leaderboard.json). Both are generated. Do not edit them by hand.

```bash
node benchmarks/leaderboard/build.mjs            # rebuild LEADERBOARD.md and leaderboard.json
node benchmarks/leaderboard/build.mjs --check    # exit 1 if the committed files are out of date
node --test benchmarks/leaderboard/test/*.test.mjs
```

## Where the numbers come from

[sources.json](sources.json) lists the committed results that feed the boards and which entry each benchmark format belongs to.

| Board | Source | What it ran |
|---|---|---|
| 2D | [headtohead](../headtohead/runs/2026-12-13-flash/README.md) | 8 app prompts, 5 formats, one call each, rendered in Chrome at 360 px, graded against a checklist |
| 2D | [openui-official](../openui-official/README.md), live | OpenUI's 7 prompts, each answer read by its own format's parser |
| 2D | [openui-official](../openui-official/README.md), offline | OpenUI's 7 committed samples written in each format, counted with one tokenizer |
| 3D | [partstream](../partstream/README.md) | 20 holdout objects, Netra's parts format against a three.js page, drawn in Chrome and graded |

Every run used `deepseek-v4.1-flash` with no reasoning. The model, prompt count, date and settings of each run are printed at the top of LEADERBOARD.md.

## Areas

Each board is split into areas. An area holds one or more metrics from one or more runs.

**2D**

| Area | What it measures |
|---|---|
| Valid | answers that pass a strict check by their own format's validator |
| Draws | answers that render in a browser without a page error stopping them |
| Has what was asked | checklist items the prompt names that a grader can see on the page |
| Speed | time to the first drawable UI and to the finished answer |
| Tokens | tokens the model reads and writes per answer, and the size of the same UI in each format |
| Renderer size | the gzipped bundle a page ships to draw the format |

**3D**

| Area | What it measures |
|---|---|
| Draws | final pictures that render and are not blank |
| Has what was asked | checklist items a grader can see in the final picture |
| Motion follows the request | moves when the prompt asks for motion, stays still when it does not |
| Speed | time to the first part on screen, to the whole scene and to the finished answer |
| Tokens | tokens read and written per answer, summed over every call |

## How a score is made

1. **Metric score, 0 to 100.** A rate (valid, drawn, items present) scores its share: 7 of 8 is 87.5. An amount where lower is better (seconds, tokens, bytes) scores the best value on the same board, run and metric divided by its own value: twice as slow as the best scores 50.
2. **Area score.** The mean of the entry's metric scores in that area.
3. **Board score.** The mean of the entry's area scores. Every area counts the same.

An area an entry was not measured in is left out of its mean and listed under the board with the reason the source gave. It is never filled with a guess or a zero. Amount scores compare entries inside one run, so a score from one run is not comparable with a score from another.

## Rules that keep it honest

- **Validity counts only strict checks.** Netra answers written as component tuples go through the engine's signature checker (`checkUiTuples`: known components, argument types, closed enums, required arguments, allowed children). Netra chat answers are mostly HTML and named-layout objects, which have no schema to check them against, so the chat pipeline has no validity score rather than a pass on a weaker check. Plain HTML has no validator either. A record that no validator checked is left out of the share and named next to it.
- **Rendered means drawn.** In the OpenUI live track an HTML block is read for the checklist but not drawn, so it does not count as rendered.
- **Motion is balanced accuracy.** The share of motion prompts that move, averaged with the share of still prompts that stay still. A page that always spins its camera gets half marks, not full marks.
- **Checklists come from the prompts' own words.** The 2D items are in [../headtohead/checklists.json](../headtohead/checklists.json). The grader is Claude Opus 5.5 and saw the formats side by side, so the grading is not blind. The grader and its blindness are printed next to every checklist score.
- **Formats with no renderer get no size score.** Plain HTML ships nothing to draw it. Zero bytes cannot be scored as a ratio to the best (every renderer would score 0), so its size area is left out with that reason. The config says so in `noRenderer`.

## The combined board

The combined board is the mean of an engine's 2D and 3D board scores. The same engine can be measured under different entries on each board, so [sources.json](sources.json) names the pairs in `combined`:

- **Netra, component prompt (2D) and parts format (3D).** The engine's own formats on both boards: compact component tuples for 2D, streamed parts for 3D.
- **Netra, chat pipeline (2D) and parts format (3D).** The same 3D entry with Netra's full chat pipeline for 2D, which writes prose, HTML and layouts around the UI. It is listed so the choice of pair does not hide the weaker 2D entry.
- **Raw code, no engine.** Plain HTML for 2D and a three.js page for 3D, from the same model.

An entry with results on one board only (OpenUI Lang, json-render) is listed but not ranked, because a missing board is not a zero.

## Limits

- One model, one call per prompt, small prompt sets (8, 7 and 20). Read the boards as one snapshot, not a ranking that would hold on other models.
- Times are network times from one machine. They change with the provider's load.
- The checklist grader is not blind, and it is the same model family that helped build Netra.
- The 2D checklist was graded on pages drawn before an engine fix this grading found. The renderer used to pre-select the first option of every radio group, which a quiz showed as an answer the person never chose. It now pre-selects only when a live formula reads the field. The grades still count the old behaviour.
- The Netra component prompt's first-drawable times are replayed from the recorded stream timings with the engine's progressive reader as of 2026-12-14, which shows children written as one list as each one closes. That fix was found and checked on these same 8 prompts. Before it, OpenUI Lang led the 2D board 82.3 to 79.5, and Netra's first drawable UI took 4.6 s (median) against OpenUI Lang's 2.1 s.
- json-render pages use a partial Tailwind build here, so they look plainer than shadcn defaults. Visual quality is not scored.

## Score your own runs

1. Run any of the benchmarks with your model. Each one writes its results into its own folder.
2. Point the paths in `sources.json` at your results, map each format to an entry, and give each entry a label for every board it appears on.
3. Run `node build.mjs`. Add `--sources your.json --out folder` to keep your boards separate.

A new benchmark needs a reader in [sources.mjs](sources.mjs): a function from its committed results to measurements (`rate`, `lower`, or `gap` with a reason). Scoring lives in [score.mjs](score.mjs) and does not change per benchmark.
