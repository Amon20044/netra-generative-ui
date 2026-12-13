# Contributing

Issues and pull requests are welcome, including first ones. Good places to start:

- **Components:** a component that draws wrong at some width, or one the catalogue is missing. Add a JSON example that shows it.
- **Flowcharts and charts:** layouts that overlap or clip. A screenshot and the spec are enough for a report.
- **3D:** shapes that come out wrong. 3D is still in progress.
- **Benchmarks:** another library, more prompts, or runs on an idle machine.
- **Docs:** steps that didn't work for you, or pages that were hard to follow.

## Set up

```bash
npm install      # Node 18.18 or later
npm test         # typecheck, build and the full library test suite
```

Useful extras:

```bash
npm run test:browser -w netra-engine   # real Chrome checks (needs Playwright)
npm run test:fuzz -w netra-engine      # seeded fuzzers
npm run bench:parser                   # streaming parser throughput
```

## Changes

- Add a test with every fix.
- The 3D engine source is `packages/netra-engine/src/three/engine.js` (with `math.js`, `sdf.js` and `meshkit.js`). `npm run build` regenerates the `*.generated.ts` files. Don't edit those by hand.
- Keep the package free of runtime dependencies.
- Note user-visible changes in `packages/netra-engine/CHANGELOG.md`.

## Benchmarks

Publish the raw data with every figure, give the sample size, and say whether a number is measured, estimated or reported by the provider. Live runs call a model and need your own key. See [benchmarks/headtohead/README.md](benchmarks/headtohead/README.md).

## Secrets

Never commit `.env` files, `.dev.vars` or API keys. Contributions are licensed under [MIT](LICENSE).
