# Live: OpenUI's seven prompts on deepseek-v4.1-flash

One call per prompt and format, temperature 0, reasoning off (Netra's automatic thinking chose Instant for all seven). Tokens counted with tiktoken gpt-5 on the raw answer.

| Format | Valid | Rendered | Asked-for items present | Output tokens (total) | Median first token | Median total time |
|---|---|---|---|---:|---:|---:|
| OpenUI Lang (official prompt) | 7/7 | not rendered here | 44/44 (100%) | 3,546 | 1.7 s | 7.4 s |
| Netra (component prompt) | 7/7 | 7/7 | 44/44 (100%) | 2,436 | 1.3 s | 4.3 s |
| Netra (chat prompt) | not checked (HTML or template blocks, no schema) | 1/1 (6 not checked: HTML or template blocks, not drawn here) | 44/44 (100%) | 13,010 | 2.3 s | 21.0 s |

## Per prompt (output tokens, asked-for items)

| Prompt | OpenUI Lang (official prompt) | Netra (component prompt) | Netra (chat prompt) |
|---|---|---|---|
| simple-table | 147 tok, 6/6 | 123 tok, 6/6 | 360 tok, 6/6 |
| chart-with-data | 226 tok, 4/4 | 131 tok, 4/4 | 376 tok, 4/4 |
| contact-form | 330 tok, 9/9 | 182 tok, 9/9 | 2254 tok, 9/9 |
| dashboard | 1118 tok, 7/7 | 618 tok, 7/7 | 4606 tok, 7/7 |
| pricing-page | 642 tok, 4/4 | 458 tok, 4/4 | 723 tok, 4/4 |
| settings-panel | 505 tok, 8/8 | 309 tok, 8/8 | 2514 tok, 8/8 |
| e-commerce-product | 578 tok, 6/6 | 615 tok, 6/6 | 2177 tok, 6/6 |
