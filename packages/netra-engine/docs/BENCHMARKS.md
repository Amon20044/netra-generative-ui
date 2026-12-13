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

`npm test` runs 2,300+ tests in about 20 seconds (sequentially, so timing budgets are stable): a generated matrix of ~1,900 named cases, seeded fuzzers (`FUZZ_N=2000 npm run test:fuzz`), adversarial model-output tests (truncation at every offset, malformed JSON, prompt injection, hanging search tools), a security corpus (20 XSS payloads against every component and sanitizer option set), algebraic properties of the 3D operator stack and quaternion maths, grading tests for the quiz engine. `npm run test:browser` runs 127 real-Chrome checks. The fuzzers have found and fixed real bugs (see the changelog).

## 5. Model latency (single observations, not a benchmark)

Through OpenCode Go with `deepseek-v4.1-flash` and reasoning disabled, measured once per prompt from a laptop on 2026-11-17: time to first byte 1.2 to 3.0 s for ordinary prompts (up to ~10 s when research runs first), total 5 to 14 s for answers with one visual. Reasoning models are slower to start. Treat these as indicative only; they depend on provider load, region and prompt length.

## 6. What we do not claim

This document makes no ranking claims. A small head-to-head with json-render and OpenUI (8 prompts, 3 models, one run each) is published with its raw data and limits in [`benchmarks/headtohead`](../../../benchmarks/headtohead/README.md). It measures validity, tokens, timing and rendering, not visual quality.

## Standards and references

- WebGPU: W3C Candidate Recommendation, https://www.w3.org/TR/webgpu/
- Reduced motion (honored by every animation): WCAG 2.2 success criterion 2.3.3, https://www.w3.org/TR/WCAG22/
- Iframe sandboxing: MDN, https://developer.mozilla.org/docs/Web/HTML/Element/iframe#sandbox
- XSS prevention practice: OWASP Cross Site Scripting Prevention Cheat Sheet, https://cheatsheetseries.owasp.org/
- Three.js: https://threejs.org/ · KaTeX: https://katex.org/ · Lucide: https://lucide.dev/
