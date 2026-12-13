# Published numbers (cited, not measured here)

Verified on 2026-11-23 by fetching each page (WebFetch / WebSearch). These are NOT results of this benchmark. Vendor
and independent sources are listed separately. Where a fetch failed, the claim is marked unverified.

## Vendor or format-owner sources

**OpenUI Lang benchmark (Thesys, vendor).** Source: https://github.com/thesysdev/openui (benchmarks folder).
- Seven scenarios: simple-table, chart-with-data, contact-form, dashboard, pricing-page, settings-panel, e-commerce-product.
- Outputs from GPT-5.2 at temperature 0. Tokens counted with tiktoken, gpt-5 encoder.
- Totals: YAML 9,122; Vercel JSON-Render 10,180; Thesys C1 JSON 9,948; OpenUI Lang 4,800.
- These are token counts. They are not output-quality scores.
- Reviewer note (mer.vin, 2026/05, https://mer.vin/2026/05/openui-lang-mit-generative-ui-that-cuts-llm-output-tokens-versus-json/):
  the same totals were recounted. A Capital & Compute article (https://capitalandcompute.net/blog/what-is-openui/) says the
  JSON versions were converted from OpenUI output rather than generated. I did not confirm that conversion in the README text
  I fetched, so treat it as the reviewer's claim.

**json-render + TOON (mateolafalce).** Title: "I Cut Vercel's json-render LLM Costs by 89% Using TOON", dated 17 Jan 2026
(found by search). The post body returned HTTP 404 on fetch, so the 89% figure is taken from the title only. Models, sample
size and whether it counts input or output tokens are unverified.

**MobileReality/mdma PR #62 "Bench/genui formats" (MDMA is a competing format; the PR's benchmark, merged 27 Jul 2026).**
https://github.com/MobileReality/mdma/pull/62. Five formats. Scores are "every time" rates: the share of scenarios where all 5
repeats rendered.

| Format | Opus 5 | GPT-5.6-terra | Gemma-4-26B |
|---|---|---|---|
| MDMA | 94.4% | 83.3% | 94.4% |
| OpenUI Lang | 83.3% | 100% | 55.6% |
| json-render | 83.3% | 72.2% | 38.9% |
| A2UI (transport) | 83.3% | 61.1% | 44.4% |
| AGenUI (A2UI SDK) | 38.9%* | 72.2% | 77.8% |

The PR does not explain the asterisk on AGenUI/Opus 5. At an 8k token ceiling, AGenUI truncated 52.2% of Opus 5
generations, against 7.8% for A2UI. The A2UI prompt is about 10.1k tokens with schema and no examples, 213 tokens with
neither flag, and about 49.6k with examples.

**Google, "Generative UI: LLMs are Effective UI Generators" (arXiv:2604.09577; Google Research, 12 authors).** The only
quantitative result in the abstract: the system's output is "at least comparable in 50% of cases" to expert-crafted results.
Human preference is reported without numbers. The authors also release the PAGEN dataset.

## Independent sources

**Very Good Ventures, GenUI model benchmark (https://verygood.ventures/blog/benchmarking-llms-for-gen-ui/).** The article
gives one structural failure count: a Gemini model (not named) sent a bare array instead of valid A2UI on 6 of 15 turns. It
gives no round-trip time figures. The detailed results are on a linked page, which I did not verify. Models named in the
article: GPT-5, GPT-5 mini, Gemini 3.6-flash, Gemini 3.5-flash, Gemini 3.5-flash-lite, Gemini 3.1-flash-lite, DeepSeek, Kimi
k2.7-code. The article does not state an overall structural hallucination rate. The author builds A2UI integrations, so
treat it as independent of the format but not neutral toward A2UI.

**EvoGenUI-Bench (arXiv:2608.29387; Peng et al., submitted 29 Aug 2026).** A multi-turn benchmark, not a format comparison.
The strongest of eight models reaches 74.9% Turn Pass while completing only 37.3% of five-turn episodes. Adjacent Pass
Retention drops to 52.4% on tool-grounded tasks.

**Vision-guided critique (arXiv:2604.05839; Sansford et al., submitted 7 Apr 2026).** The abstract reports "up to 17.8%
increase in performance over three refinement cycles" on WebDev Arena requests. It also says LoRA fine-tuning achieves 25%
of the gains of the best critic-in-the-loop solution. The abstract gives no figure for unguided self-refinement, so the
claim that unguided self-refinement is marginal is unverified here.

## How these relate to this benchmark
- None of these sources used the same models, prompts or token caps as this run.
- Token totals above are counts for fixed outputs. Our live token counts are provider-reported for different outputs.
- Format rates in the MDMA PR are on that PR's scenarios and models. They are not comparable to our 8 prompts.
