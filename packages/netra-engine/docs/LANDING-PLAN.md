# The plan for the world's best landing page for netra-engine

The page has one job: make a developer who is about to build a chat UI **feel the difference in under ten seconds**, then give them the path to ship in five minutes. Everything below serves that.

## 1. The one idea

> **Your AI answers with a living interface, not a wall of text. Deterministic, safe, themed, and it checks its own work.**

Everything else (director, 3D, quizzes, review harness, benchmarks) is proof of that sentence.

## 2. Who it is for, and what they fear

| Reader | Wants | Fears |
| --- | --- | --- |
| Builder of an AI chat/agent product | A visual answer layer that does not break | Model output that crashes, clips, or is unsafe in an iframe |
| Edtech / explainer team | Quizzes, animated explainers, 3D that teaches | Hallucinated, ugly, static output |
| Platform engineer | One dependency, any model, edge-ready | Lock-in, bundle weight, security review |

Every section answers one fear with evidence, not adjectives.

## 3. Structure (top to bottom)

1. **Hero (the proof, not a slogan).** A live, working chat on the page itself: one prompt box, three starter prompts (3D heart, quicksort, "quiz me"). The first answer streams in the page within a second. Headline = the one idea. Sub = "npm i netra-engine". Two buttons: *Try it* (scrolls into the live demo) and *Copy install*. No gradients, no stock art: the product is the art.
2. **Three-up of the medium decision.** One question, three answers side by side: text, animated UI, 3D, each animated and interactive. Caption: "The director picks the medium; you never prompt for it."
3. **3D, rebuilt in front of you.** The signature section: a scene you can edit by talking: "make the wheels red", "hollow the shaft", "delete blade 3". Show the patch JSON streaming next to the model updating in place. This is the differentiator no competitor shows.
4. **It checks its own work.** A split view: v1 with a dead button and overflow, the browser check's findings, v2, v3. Numbers: the 11 review rules, the hidden-browser probe.
5. **Safe by construction.** Sandbox, CSP, sanitizer, what is blocked and why. One diagram.
6. **Integrate in five minutes.** Three tabs (Next.js route, Cloudflare Worker, any provider), each ~15 lines, copy buttons, verified snippets (tested in CI).
7. **Honest benchmarks.** Only measured, reproducible numbers: tests (2,400+), real-Chrome checks (115), runtime sizes, time to first visual on a throttled phone, with the command to reproduce each. A "what it does not do yet" list builds more trust than any claim.
8. **FAQ (AEO).** Questions people type into AI search, answered in two sentences each with a source link; marked up as FAQPage.
9. **Footer CTA.** Install command, GitHub, docs, changelog.

## 4. Design rules

- Same language as the product: flat, quiet, ChatGPT/Claude-like. One accent (#d97757), solid surfaces, hairline borders, 12px radius, system font. A gradient only as a light effect.
- Every animation is purposeful (it explains) and obeys the speed slider and reduced motion.
- Mobile first: the demo and the 3D section must work at 360px; touch keeps native scroll until "Interact" is on.
- Performance budget: LCP under 2 s on a 4G phone; the 3D engine loads when scrolled near, preloaded in parallel; no layout shift (reserve the poster height).
- Accessibility: keyboard reachable controls, captions for any motion, contrast checked by the same probe the product ships.

## 5. SEO / AEO / GEO

- Title and H1 carry the category ("generative UI for AI chat"), not the brand pun. One H1, a clean heading outline.
- JSON-LD: `SoftwareApplication`, `FAQPage`, `HowTo` for the install. `llms.txt` and `llms-full.txt` current; `robots.txt` allows AI crawlers; sitemap.
- Answer-first copy: each section opens with the sentence an AI answer would quote, then the evidence. Stable anchors for every claim.
- Canonical domain attached (needs the custom domain; today it is workers.dev). Open Graph card = a real screenshot of the 3D edit loop.
- Comparison pages ("vs hand-written Three.js", "vs Vercel AI SDK generative UI", "vs Artifacts"), each with measured differences only.

## 6. Proof assets to produce

1. A 20-second screen capture of the edit loop (talk, patch, in-place update, review v1 to v3).
2. A reproducible benchmark script and a results table in the repo.
3. A "build this in 5 minutes" video that ends on a deployed Worker URL.
4. Three customer-style demos: quiz teacher, engineering explainer, data explainer.

## 7. Measures of success

Time to first interaction in the hero demo; install-command copy rate; demo-to-install ratio; scroll depth to the 3D section; share of AI-search answers that cite the page (track with a fixed prompt set monthly).

## 8. Order of work

1. Replace the marketing hero with the live demo (biggest lift in conversion).
2. Build the 3D edit-loop section (the differentiator).
3. Review-harness before/after section from real captured runs.
4. Integration tabs with CI-verified snippets.
5. Benchmarks page with reproduce commands.
6. SEO/AEO pass and the custom domain.
