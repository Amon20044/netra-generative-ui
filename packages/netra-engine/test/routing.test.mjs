// The director picks 3D for concrete physical things (organs, cells, machines, vehicles, structures, landforms, fireworks) even when the
// question is phrased "how does X work", and keeps 2D for diagrams, data, maths and optics. Checked against the eval corpus's DEV cards
// only (the hold-out split is never tuned against).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planByRules } from "../dist/planner/plan.js";

const corpus = JSON.parse(readFileSync(new URL("./fixtures/corpus.json", import.meta.url), "utf8"));
const plan = (q) => planByRules({ query: q, turns: 0, hasData: false, hasTemplates: false, visuals: "always" });

test("routing: every dev prompt whose card needs 3D is routed to 3D; no 2D card is", () => {
  const miss = corpus.dev.filter((r) => r.medium === "3d" && !plan(r.prompt).features.scene3d).map((r) => r.id);
  const wrong = corpus.dev.filter((r) => r.medium === "2d" && plan(r.prompt).features.scene3d).map((r) => r.id);
  assert.deepEqual(miss, [], "3D cards routed elsewhere");
  assert.deepEqual(wrong, [], "2D cards routed to 3D");
});

test("routing: everyday words that look physical do not trigger 3D", () => {
  for (const q of ["Fill the cells in this spreadsheet with totals", "Keep an eye on the budget chart", "How does a lens form an image?", "Compare GDP of India and China", "Explain how a TCP handshake works", "Explain photosynthesis"]) {
    assert.notEqual(plan(q).features.scene3d, true, q);
  }
  for (const q of ["How do our lungs take in oxygen?", "How does a lift go up and down?", "How does a Diwali anar firework make its sparks?", "Show the parts of an animal cell", "How does an electric motor work?", "How does a spacecraft dock with the space station?"]) {
    assert.equal(plan(q).features.scene3d, true, q);
  }
});
