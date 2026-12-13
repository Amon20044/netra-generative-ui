# OpenUI official benchmark, with Netra

netra-engine 0.3.1. Token counts with tiktoken `encoding_for_model("gpt-5")`, the same counter as OpenUI's run-benchmark.ts. OpenUI, YAML, json-render and C1 files are OpenUI's own committed samples.

| Scenario | YAML | Vercel JSON-Render | Thesys C1 JSON | OpenUI Lang | Netra | Netra vs OpenUI | Netra vs Vercel |
|---|---:|---:|---:|---:|---:|---:|---:|
| simple-table | 317 | 340 | 322 | 148 | 108 | -27.0% | -68.2% |
| chart-with-data | 465 | 520 | 498 | 231 | 138 | -40.3% | -73.5% |
| contact-form | 763 | 893 | 824 | 294 | 232 | -21.1% | -74.0% |
| dashboard | 2129 | 2247 | 2182 | 1226 | 624 | -49.1% | -72.2% |
| pricing-page | 2231 | 2487 | 2285 | 1195 | 795 | -33.5% | -68.0% |
| settings-panel | 1078 | 1244 | 1195 | 540 | 296 | -45.2% | -76.2% |
| e-commerce-product | 2146 | 2449 | 2344 | 1166 | 847 | -27.4% | -65.4% |
| **TOTAL** | **9129** | **10180** | **9650** | **4800** | **3040** | **-36.7%** | **-70.1%** |

Estimated generation time at 60 tokens per second: OpenUI Lang 80.0 s, Netra 50.7 s, Vercel JSON-Render 169.7 s for all seven.

## Netra checks

| Scenario | Valid | Rendered | Components | Visible content | Behaviour |
|---|---|---|---:|---:|---:|
| simple-table | yes | yes | 3 | 25/25 | 0/0 |
| chart-with-data | yes | yes | 8 | 23/23 | 0/0 |
| contact-form | yes | yes | 3 | 18/18 | 24/24 |
| dashboard | yes | yes | 18 | 128/128 | 0/0 |
| pricing-page | yes | yes | 38 | 114/114 | 6/6 |
| settings-panel | yes | yes | 12 | 26/26 | 15/15 |
| e-commerce-product | yes | yes | 37 | 62/62 | 24/24 |
| **all 7** | 7/7 | 7/7 | 119 | **396/396 (100.0%)** | **69/69 (100.0%)** |

Every scenario passed every check.

