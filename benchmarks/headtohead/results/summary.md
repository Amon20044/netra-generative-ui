# Head-to-head live results (generated 2026-11-22T20:05:39.986Z)

n = 96 live records: 4 formats x 3 models x 8 prompts, one run each. Cells show the median with [min-max] over the prompts of that group (n = 8). Small n: no significance claims.

## Per format and model

| format | model | ok/n | valid (framework validator) | TTFT ms | first renderable ms | total ms | output tokens | tokens/s |
|---|---|---|---|---|---|---|---|---|
| html-control | claude-haiku-5-5 | 8/8 | n/a (no framework validator) | 4,570 [943-11,622] | 8,357 [5,416-15,466] | 16,228 [11,387-27,329] | 4,764 [2,722-7,150] | 377.8 [296.6-455.2] |
| html-control | deepseek-v4.1-flash | 8/8 | n/a (no framework validator) | 1,297 [1,136-1,696] | 10,045 [5,252-13,173] | 16,115 [13,328-24,922] | 2,741 [2,045-4,560] | 187.8 [166.5-227.1] |
| html-control | gpt-6-luna | 8/8 | n/a (no framework validator) | 7,631 [3,742-12,968] | 12,206 [8,217-18,265] | 25,110 [14,384-34,107] | 3,049 [1,923-4,966] | 193 [175.1-266.4] |
| jsonrender-shadcn | claude-haiku-5-5 | 8/8 | 8/8 | 11,314 [4,317-18,457] | 11,703 [4,626-18,686] | 16,655 [5,821-26,777] | 3,847 [1,126-6,518] | 753.2 [521.3-1,067.9] |
| jsonrender-shadcn | deepseek-v4.1-flash | 8/8 | 8/8 | 1,640 [1,231-2,208] | 1,986 [1,783-2,603] | 9,022 [6,186-33,886] | 1,466 [855-6,586] | 190.1 [146.3-218.2] |
| jsonrender-shadcn | gpt-6-luna | 8/8 | 7/8 | 9,633 [5,469-14,993] | 10,065 [5,870-15,399] | 15,781 [9,742-28,209] | 1,978 [1,190-4,112] | 308.4 [223.8-403.2] |
| netra-flow | claude-haiku-5-5 | 8/8 | 8/8 | 8,155 [5,417-17,317] | 10,649 [7,385-19,721] | 12,748 [7,841-28,298] | 2,845 [1,637-6,822] | 619.4 [371.2-759.5] |
| netra-flow | deepseek-v4.1-flash | 8/8 | 8/8 | 1,576 [1,202-5,013] | 4,799 [1,937-8,429] | 14,654 [7,582-21,698] | 1,708 [453-3,263] | 140 [86.8-171.3] |
| netra-flow | gpt-6-luna | 8/8 | 8/8 | 9,755 [1,739-20,007] | 12,446 [3,918-24,716] | 19,107 [4,066-31,702] | 2,147 [456-3,508] | 276.8 [163.7-365.2] |
| openui-lang | claude-haiku-5-5 | 8/8 | 7/8 | 11,236 [1,055-30,053] | 11,245 [1,134-30,054] | 13,465 [3,660-32,433] | 2,769 [826-7,483] | 962.2 [317.1-3,144.3] |
| openui-lang | deepseek-v4.1-flash | 8/8 | 8/8 | 1,919 [1,308-2,595] | 1,920 [1,323-2,595] | 5,906 [4,244-14,831] | 634 [310-2,530] | 149 [116.1-200.7] |
| openui-lang | gpt-6-luna | 8/8 | 7/8 | 5,199 [3,422-22,208] | 5,311 [3,560-22,571] | 9,074 [7,167-28,117] | 927 [623-2,861] | 319.3 [176.3-561.8] |

## Streaming and validity (per format)

| format | records | renderable prefixes, median share [min-max] | parse ops/s (median of per-record p50) | render ok (Chrome, 360 px) |
|---|---|---|---|---|
| netra-flow | 24 | 53% [1-77] | 80,069 (taken under load) | 16/24 |
| jsonrender-shadcn | 24 | 95% [0-98] | 7,410 (taken under load) | 24/24 |
| openui-lang | 24 | 99% [98-100] | 1,337 (taken under load) | 24/24 |
| html-control | 24 | 58% [24-100] | n/a (no framework validator) | 24/24 |

## Caveats
- Timings are network timings from one machine under a 1-minute load average of 52 to 360 on 10 cores (see README). They are not comparable across runs.
- Renderable-partial and validity are defined per framework (see README). The HTML control has no framework validator (null).
- Costs: null where the provider sent no list cost.
