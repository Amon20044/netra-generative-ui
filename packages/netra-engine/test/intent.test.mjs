// Intent and medium routing over 100+ labelled prompts, single and multi-turn (test/fixtures/intent.json, copied from the app eval set). Every miss is listed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planByRules } from "../dist/planner/plan.js";

const { items } = JSON.parse(readFileSync(new URL("./fixtures/intent.json", import.meta.url), "utf8"));
const route = (it) => {
  const p = planByRules({ query: it.q, history: it.history, turns: it.turns ?? 0, scenes: it.scenes ?? 0, hasData: false, hasTemplates: false, visuals: "always" });
  return { is3d: p.features.scene3d === true, quiz: p.features.quiz === true || p.medium === "quiz", medium: p.medium };
};
const ok = (it, r) => ({ "3d": r.is3d, "2d": !r.is3d && !r.quiz, flat: !r.is3d && !r.quiz, "text-or-flat": !r.is3d && !r.quiz, quiz: r.quiz }[it.expect]);

test(`intent: ${items.length} labelled prompts (single and multi-turn) are routed to the right medium`, () => {
  const misses = items.filter((it) => !ok(it, route(it))).map((it) => `${it.expect} <- ${route(it).medium}: ${it.q}${it.history ? ` (after "${it.history.at(-1)}")` : ""}`);
  assert.ok(items.length >= 100);
  assert.deepEqual(misses, []);
});
