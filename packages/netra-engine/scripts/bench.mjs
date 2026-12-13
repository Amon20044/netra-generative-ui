// Micro-benchmarks for the deterministic layers. Run: node scripts/bench.mjs
import { performance } from "node:perf_hooks";
import { TemplateRegistry, builtinSources, resolveIcons, resolveIcon, planByRules, StreamingFlowParser, renderTemplate } from "../dist/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";

function bench(name, fn, ms = 400) {
  for (let i = 0; i < 200; i++) fn(i);
  let n = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < ms) { for (let i = 0; i < 50; i++) fn(n + i); n += 50; }
  const dt = performance.now() - t0;
  console.log(`${name.padEnd(46)} ${(n / dt * 1000).toLocaleString("en-US", { maximumFractionDigits: 0 }).padStart(11)} ops/s   ${(dt / n * 1000).toFixed(2).padStart(8)} µs/op`);
}

const reg = new TemplateRegistry(builtinSources());
const stats = { items: Array.from({ length: 6 }, (_, i) => ({ label: "Metric " + i, value: "4" + i + "k", delta: i % 2 ? 0.1 : -0.2, icon: ["gauge", "zap", "bug"][i % 3] })) };
bench("render stat-grid (6 cards, icons, cached AST)", () => reg.render("stat-grid", stats));
bench("compile + render a template from scratch", () => renderTemplate("<ul>{{#each items}}<li>{{label}} {{value | number}}</li>{{/each}}</ul>", { items: stats.items.map((x, i) => ({ ...x, value: i * 1000 })) }));
const html = reg.render("stat-grid", stats) + reg.render("steps", { items: [{ title: "a" }, { title: "b" }] });
bench("resolveIcons on a 12-icon document", () => resolveIcons('<p>' + '<span class="nx-icon" data-icon="lucide:rocket"></span>'.repeat(12) + '</p>'));
bench("predict an unknown icon (unique name each time)", (i) => resolveIcon("shoping-cart-" + i + "x"));
bench("planByRules (the director)", (i) => planByRules({ query: "Explain how quicksort works " + i, turns: 2, hasData: false, hasTemplates: false, visuals: "always" }));
const big = "Intro paragraph. ".repeat(20) + '<netra-ui title="x"><div>' + "<p>row</p>".repeat(400) + "</div></netra-ui>" + " outro. ".repeat(20);
bench(`flow parser, ${(big.length / 1024).toFixed(0)}KB streamed in 64-char chunks`, () => { const p = new StreamingFlowParser(); for (let i = 0; i < big.length; i += 64) p.feed(big.slice(i, i + 64)); p.flush(); });
bench("buildSrcDoc (sanitize + icons + kit) on a component", () => buildSrcDoc(html, { sanitizeOptions: { allowForms: true } }), 600);
