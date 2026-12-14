# Head-to-head live results (generated 2026-12-14T04:16:32.532Z)

n = 40 live records: 5 formats x 1 models x 8 prompts, one run each. Cells show the median with [min-max] over the prompts of that group (n = 8). Small n: no significance claims.

## Per format and model

| format | model | ok/n | valid (framework validator) | TTFT ms | first renderable ms | total ms | output tokens | tokens/s |
|---|---|---|---|---|---|---|---|---|
| html-control | deepseek-v4.1-flash | 8/8 | n/a (no framework parser, so HTML is checked by rendering only) | 1,595 [1,079-1,689] | 13,602 [6,845-23,212] | 27,530 [11,180-47,375] | 3,266 [1,362-5,823] | 128.1 [105.5-135.9] |
| jsonrender-shadcn | deepseek-v4.1-flash | 8/8 | 7/8 | 2,194 [1,821-3,344] | 2,905 [2,502-4,196] | 17,350 [10,714-23,563] | 1,812 [1,090-2,683] | 123 [107.5-134.8] |
| netra-flow | deepseek-v4.1-flash | 8/8 | n/a (HTML or named-layout bodies: no schema to check them against) | 2,462 [1,628-3,052] | 7,586 [3,151-14,751] | 18,264 [7,488-45,108] | 1,664 [519-4,971] | 98.2 [88.6-116.5] |
| netra-ui | deepseek-v4.1-flash | 8/8 | 4/8 | 1,652 [1,168-2,260] | 2,023 [1,547-2,827] | 5,810 [4,073-9,323] | 353 [211-548] | 86.7 [70-109.9] |
| openui-lang | deepseek-v4.1-flash | 8/8 | 6/8 | 2,063 [1,289-2,714] | 2,075 [1,312-2,714] | 8,111 [5,418-15,336] | 632 [433-1,180] | 105.4 [90.3-113.2] |

## Streaming and validity (per format)

| format | records | renderable prefixes, median share [min-max] | parse ops/s (median of per-record p50) | render ok (Chrome, 360 px) |
|---|---|---|---|---|
| netra-flow | 8 | 72% [17-93] | 9,855 | 7/8 |
| netra-ui | 8 | 90% [83-95] | 30,341 | 8/8 |
| jsonrender-shadcn | 8 | 95% [93-97] | 18,052 | 8/8 |
| openui-lang | 8 | 99% [98-100] | 5,877 | 8/8 |
| html-control | 8 | 54% [36-65] | n/a (no framework validator) | 8/8 |

## Caveats
- Timings are network timings from one machine under a 1-minute load average of 1.6 to 5.4 on 10 cores (measured before each call, 40 of 40 records). They are not comparable across runs.
- Renderable-partial and validity are defined per framework (see README). The HTML control has no framework validator (null).
- Costs: null where the provider sent no list cost.
