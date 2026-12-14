# Benchmarks and methodology

Everything below was measured on the machine and versions listed, by the scripts in this repository. Nothing is taken from a third party. Numbers are for the deterministic layers of this package; model latency depends entirely on your model and is reported separately and honestly as single observations.

## Environment

- Apple M5, macOS, Node.js v24.22.2
- Chrome (stable channel) driven by Playwright 1.64 for the browser suite
- Three.js 0.187.0 (`three.webgpu.js`), KaTeX 0.16.22

## 1. Deterministic hot paths (`npm run bench`)

`scripts/bench.mjs` warms each function, then runs it for 400 ms and reports operations per second.

| Operation | Throughput | Per op |
|---|---|---|
| Render a 6-card `stat-grid` from a cached template AST | ~82,000 / s | 12 µs |
| Compile and render a template from scratch | ~106,000 / s | 9 µs |
| Director decision (the full rule graph, 12 languages) | ~160,000 / s | 6 µs |
| Predict an unknown icon name (unique each call, no cache) | ~38,000 / s | 26 µs |
| Resolve icon placeholders in a 12-icon document | ~70,000 / s | 14 µs |
| Stream-parse 4 KB in 64-byte chunks | ~28,000 / s | 35 µs |
| Build a sanitized iframe document for a component | ~9,000 / s | 107 µs |

Results vary run to run by roughly ±20% on a laptop. The test suite asserts generous budgets (5x to 10x headroom) so regressions such as an accidental O(n²) are caught without CI noise (`test/perf.test.mjs`): a 1 MB answer streamed in 64-byte chunks parses in well under a second and scales linearly with size.

## 2. Prompt size: gating by the director

These sizes are from an early 0.2 build and are out of date. Newer figures: [`benchmarks/ANALYSIS.md`](../../../benchmarks/ANALYSIS.md).

The director only describes enabled features to the model, which shortens the prompt.

| Message | System prompt |
|---|---|
| (everything described) | 32,277 chars |
| "hi" | 293 chars |
| "Why is the sky blue?" | 14,773 chars |
| "Explain bubble sort" | 19,345 chars |
| "Explain how a rocket works" (3D on) | 26,391 chars |
| "quiz me on rockets" | 17,475 chars |

Characters, not tokens; divide by roughly 3.6 for an English-and-JSON estimate.

## 3. Shipped runtime sizes (source, unminified)

| Piece | Size | Injected when |
|---|---|---|
| 3D engine (with math) | ~241 KB (73 KB gzip) | the document contains a 3D scene |
| Quiz runtime | ~18 KB | the document contains a quiz |
| Motion runtime (`NX`) | ~23 KB | the document uses it |
| Layout guard | ~2 KB | any script-enabled document |

## 4. Correctness suites (what "tested" means here)

`npm test` runs about 2,980 tests in about 20 seconds (sequentially, so timing budgets are stable): a generated matrix of ~1,900 named cases, seeded fuzzers (`FUZZ_N=2000 npm run test:fuzz`), adversarial model-output tests (truncation at every offset, malformed JSON, prompt injection, hanging search tools), a security corpus (20 XSS payloads against every component and sanitizer option set), algebraic properties of the 3D operator stack and quaternion maths, grading tests for the quiz engine. `npm run test:browser` runs 127 real-Chrome checks. The fuzzers have found and fixed real bugs (see the changelog).

## 5. Model latency (single observations, not a benchmark)

Through OpenCode Go with `deepseek-v4.1-flash` and reasoning disabled, measured once per prompt from a laptop on 2026-11-17: time to first byte 1.2 to 3.0 s for ordinary prompts (up to ~10 s when research runs first), total 5 to 14 s for answers with one visual. Reasoning models are slower to start. Treat these as indicative only; they depend on provider load, region and prompt length.

## 6. 3D generation: Netra PartStream

[Netra PartStream](https://github.com/Amon20044/netra-generative-ui/tree/main/benchmarks/partstream) sends 3D requests through the full chat pipeline and records, from the moment the request is sent: first words, the scene placeholder, the **first part on screen**, the whole scene, the end of the answer, model calls, prompt and completion tokens, how many problems the scene checker measures before and after its review, and whether each scene draws and moves. The baseline asks the same model for one complete three.js page. It runs against any OpenAI-compatible endpoint.

Reference run, 20 holdout prompts, `deepseek-v4.1-flash` via OpenCode Go, temperature 0, reasoning off, 2026-12-14, one run per format:

| median / p90 | three.js page | Netra |
|---|---:|---:|
| First part on screen | 21.4 s / 24.9 s | 4.2 s / 6.1 s |
| Whole scene | 21.4 s / 24.9 s | 12.3 s / 15.0 s |
| Answer done | 21.4 s / 24.9 s | 15.4 s / 24.1 s |
| Model calls | 1 / 1 | 3 / 4 |
| Prompt tokens | 172 / 175 | 25,604 / 32,429 |
| Completion tokens | 3,409 / 3,825 | 2,691 / 3,674 |
| Problems measured, before → after review | n/a | 25 → 23 |
| Checklist score, 87 items, one grader who knew which system drew each picture | 73 (83.9%) | 67.5 (77.6%) |

The three.js pages scored higher on the checklist and use far fewer prompt tokens. Netra shows the first part about five times sooner and finishes the scene sooner.

## 7. Leaderboard

The [leaderboard](https://github.com/Amon20044/netra-generative-ui/blob/main/benchmarks/leaderboard/LEADERBOARD.md) is built from the committed results of the head-to-head run, OpenUI's benchmark and PartStream, all on `deepseek-v4.1-flash`. It scores each entry from 0 to 100 per area (valid, draws, has what was asked, speed, tokens, renderer size for 2D; draws, has what was asked, motion, speed, tokens for 3D), takes the mean of the areas, and combines 2D and 3D for an engine that does both. Validity counts only strict checks. An area that was not measured is named, not guessed. Method and limits: [benchmarks/leaderboard](https://github.com/Amon20044/netra-generative-ui/blob/main/benchmarks/leaderboard/README.md).

| | 2D | 3D | Combined |
|---|---:|---:|---:|
| Netra (component prompt, parts format) | 82.6 | 75.6 | 79.1 |
| OpenUI Lang | 82.1 | no 3D | not ranked |
| json-render (shadcn) | 73.0 | no 3D | not ranked |
| Raw code, no engine | 68.0 | 75.8 | 71.9 |
| Netra chat pipeline (2D) | 55.2 | 75.6 | 65.4 |

## 8. What we do not claim

The leaderboard is one model, one call per prompt and small prompt sets (8, 7 and 20). Netra's 2D lead is half a point, inside what another run could change, and appeared only after a streaming fix found on the same prompts. The checklist grader was not blind. Visual quality is not scored. The head-to-head run, its raw-data policy and limits are in [`benchmarks/headtohead`](https://github.com/Amon20044/netra-generative-ui/tree/main/benchmarks/headtohead).

## Standards and references

- WebGPU: W3C Candidate Recommendation, https://www.w3.org/TR/webgpu/
- Reduced motion (honored by every animation): WCAG 2.2 success criterion 2.3.3, https://www.w3.org/TR/WCAG22/
- Iframe sandboxing: MDN, https://developer.mozilla.org/docs/Web/HTML/Element/iframe#sandbox
- XSS prevention practice: OWASP Cross Site Scripting Prevention Cheat Sheet, https://cheatsheetseries.owasp.org/
- Three.js: https://threejs.org/ · KaTeX: https://katex.org/ · Lucide: https://lucide.dev/
