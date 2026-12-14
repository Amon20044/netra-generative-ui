# Netra PartStream

A benchmark for generative 3D in a chat: how soon a person sees the model they asked for, how much it costs in tokens, and how well the result matches the request.

It is named for its headline number, **time to first part**: the time from sending a request to the first piece of the model appearing on screen. A system that writes a whole three.js page can show nothing until the page is complete. A system that streams parts can show the first one after a few seconds and keep building in front of the person.

PartStream runs against any OpenAI-compatible chat endpoint, so you can run it with your own model and key.

## What it measures

Every timing is taken from the moment the request is sent, on the stream as a browser would receive it.

| Metric | Netra format | three.js format |
| --- | --- | --- |
| first words | first non-blank text of the answer | not measured (the answer is code) |
| scene placeholder | the 3D panel opens | none |
| **first part on screen** | the first part is added to the live scene | the page is complete (its first pixel) |
| whole scene | the first complete scene is ready | the page is complete |
| answer done | the stream ends, after the review loop | the page is complete |
| model calls | every call the pipeline made | 1 |
| prompt / completion tokens | summed over every call, as the endpoint reports them | as reported |
| problems measured | what the engine's checker finds in the scene (floating parts, hidden labels, parts poking through, inputs it could not use), before and after the review loop | not measured |
| drawn | the final picture rendered and is not blank | same |
| moving where asked | two frames one second apart differ, for prompts that ask for motion | same |
| scene declares motion | the scene gives some part an animation, for prompts that ask for motion | can't tell |
| checklist score (optional) | each prompt lists what a person should see; a grader marks each item yes, partly or no | same |

Median and 90th percentile (nearest rank) are reported for every number. Problems are counted with one engine build for every run you compare, so runs made with older engines are measured the same way.

A round part spinning in place (a whisk, a potter's wheel) barely changes pixels, so "moving where asked" undercounts motion. That is why "scene declares motion" is reported beside it.

## Formats

- `netra`: the full Netra chat pipeline (`createArtifactStreamResponse`): a short answer, the 3D builder running in parallel, and the review loop that checks the scene and asks the model to fix what it finds. These are the options Netra Studio uses for a 3D request: flow mode, visuals always, follow-ups, scripts allowed, parallel 3D builder.
- `threejs`: the baseline. The model writes one HTML page that loads three.js from a CDN and builds the object. The system prompt is in [run.mjs](run.mjs).

## Prompt sets

[prompts.mjs](prompts.mjs) holds three sets. Every prompt is sent as `Build a 3D model. ` followed by the prompt, and comes with a checklist of what should be visible.

- `main`: 12 objects used while the engine was built. Not a holdout.
- `holdout`: 20 objects that were in no engine test, fixture, asset or prompt example when first run.
- `holdout3`: 20 more, written after the first holdout's fixes.

Once these are public, none of them is a holdout for later engine versions. To test unseen objects, add your own set with the same shape.

## Run it

Needs Node 18 or later. From the repository root:

```sh
npm install
npm run build                                 # builds packages/netra-engine
npx playwright install --only-shell chromium  # the renderer's browser
cd benchmarks/partstream
```

Point it at an endpoint. The key is read from the environment, sent only in the request header, and never written to a file.

```sh
export PARTSTREAM_BASE_URL=https://your-endpoint/v1   # or OPENAI_BASE_URL
export PARTSTREAM_API_KEY=...                         # or OPENAI_API_KEY
```

Then run, render and summarise. Each step reads and writes `runs/<model>-<set>-<format>[-<run>]/`.

```sh
node run.mjs --model <model id> --set holdout3 --format netra --live
node run.mjs --model <model id> --set holdout3 --format threejs --live
node render.mjs  --dir runs/<model>-holdout3-netra
node render.mjs  --dir runs/<model>-holdout3-threejs
node metrics.mjs --dir runs/<model>-holdout3-threejs --dir runs/<model>-holdout3-netra --json metrics.json
node gallery.mjs --dir runs/<model>-holdout3-threejs --dir runs/<model>-holdout3-netra
```

Without `--live`, `run.mjs` only lists what it would send. A run resumes: prompts that already have a record are skipped.

Options for `run.mjs`: `--temperature` (default 0), `--reasoning <effort>` (sent as `reasoning_effort`, left out by default), `--concurrency` (default 3), `--only <prompt id>`, `--run <label>` to keep repeated runs apart, `--pkg <path>` to test another build of the engine, `--no-usage` for endpoints that reject `stream_options`.

### Grading (optional)

The checklist score needs a grader. Two ways, and the README of any result should say which was used:

```sh
node grade.mjs --dir runs/<run> --template                 # a blank sheet for a person
node grade.mjs --dir runs/<run> --score --from template    # after filling it in

node grade.mjs --dir runs/<run> --judge <vision model id>  # a vision model on an OpenAI-compatible endpoint
node grade.mjs --dir runs/<run> --score --from judge/<vision model id>
```

The judge sees each picture alone with its prompt and checklist, never beside another system's answer. Its answers are cached in the run folder. If a call fails or hits a usage limit the run stops: there is no fallback to another model. The judge endpoint can differ from the generation endpoint (`PARTSTREAM_JUDGE_BASE_URL`, `PARTSTREAM_JUDGE_API_KEY`).

## Reporting a result

- Name the model id exactly, the endpoint, the temperature and the reasoning setting.
- Give the engine build `run.mjs` prints (version, commit, build hash). It is stored in every record.
- Report median and p90, with the number of records.
- Report the losses as well as the wins.
- If you graded, say who or what graded, and whether the grader knew which system drew each picture.
- Keep raw records out of public repos if your prompts or outputs are private. `runs/` is git-ignored.

## Reference result

One run per format on `holdout3`, made with an earlier private copy of this harness that used the same pipeline options.

- Model: `deepseek-v4.1-flash` via OpenCode Go, temperature 0, reasoning effort `none`, 2026-12-14.
- Engine: netra-engine 0.3.1 source with the unreleased 0.4.0 changes (commit 873b3e7 plus uncommitted work).
- Problems were counted with build `b8fa40dc81fc` (an earlier count with `94448b0633c5` gave the same totals).
- The summary the [leaderboard](../leaderboard/LEADERBOARD.md) reads is [results/holdout3-deepseek-v4.1-flash.json](results/holdout3-deepseek-v4.1-flash.json), written by `metrics.mjs --json`. These records carry no timestamps. `run.mjs` stores one in every record from now on.

| median / p90 (20 prompts each) | three.js page | Netra |
| --- | --- | --- |
| first words | n/a | 1.3 s / 1.9 s |
| scene placeholder | n/a | 2.3 s / 3.1 s |
| **first part on screen** | 21.4 s / 24.9 s | **4.2 s / 6.1 s** |
| whole scene | 21.4 s / 24.9 s | 12.3 s / 15.0 s |
| answer done | 21.4 s / 24.9 s | 15.4 s / 24.1 s |
| model calls | 1 / 1 | 3 / 4 |
| prompt tokens | 172 / 175 | 25,604 / 32,429 |
| completion tokens | 3,409 / 3,825 | 2,691 / 3,674 |
| parts streamed | n/a | 21 / 63 |
| problems measured, before → after review (total) | n/a | 25 → 23 |
| scenes the review changed | n/a | 3 of 20 |
| drawn | 20 of 20 | 20 of 20 |
| moving, where the prompt asks for motion | 7 of 8 | 4 of 8 |
| moving, where the prompt does not ask | 9 of 12 | 6 of 12 |
| scene declares motion, where asked | can't tell | 7 of 8 |
| checklist score (87 items) | **73 (83.9%)** | 67.5 (77.6%) |

What this says, plainly:

- Netra puts the first part on screen about five times sooner, and the whole scene arrives in a little over half the time the three.js page needs.
- The three.js pages scored higher on the checklist: 73 against 67.5 items. Prompt by prompt, Netra won 6, tied 2 and lost 12.
- Netra sends far more prompt tokens: about 25,600 per request, against 172. Its system prompt is long and the review loop makes extra calls. The prompt is the same for every request, so an endpoint with prompt caching serves most of it from cache.
- The checker found problems in 12 of the 20 first scenes. The review loop changed only 3 of them and removed 2 of 25 measured problems.
- Motion went both ways. The three.js pages moved for 7 of the 8 prompts that asked, and also for 9 of the 12 that did not, mostly a camera that spins on its own. Netra moved for 4 of 8 and stayed still for 6 of 12. Scored as balanced accuracy, that is 56% against 50%.
- The checklist was graded by one grader (Claude Opus 5.5, `claude-opus-5-5`) who knew which system drew each picture. Treat the score as one non-blind reading, not a verdict. The table pools the 87 items. The leaderboard averages each prompt's share instead, so every prompt counts the same: 83.6% against 77.7%.
- One run per format: run-to-run variance is not measured here.

## Files

- [prompts.mjs](prompts.mjs): the prompt sets and checklists
- [lib.mjs](lib.mjs): arguments, the endpoint, the streaming client, the engine loader and the problem counter
- [run.mjs](run.mjs): sends the prompts and records timings, tokens and scenes
- [render.mjs](render.mjs): draws each record in headless Chrome and checks it
- [metrics.mjs](metrics.mjs): the summary table
- [gallery.mjs](gallery.mjs): an HTML page of every picture, side by side
- [grade.mjs](grade.mjs): optional checklist grading by a person or a vision model
