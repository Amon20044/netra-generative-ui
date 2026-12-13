import test from "node:test";
import assert from "node:assert/strict";
import { createDesignStage, DESIGN_DIRECTOR_SYSTEM, runPipeline, planByRules, buildFlowPrompt } from "../dist/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { readArtifactStream } from "../dist/stream/index.js";
import { applyModules, resolveModules, parseModuleOverrides, MODULE_PRESETS } from "../dist/agent/index.js";

const ctx = (query, extra = {}) => ({ query, turns: 0, hasData: false, hasTemplates: false, visuals: "always", ...extra });
const BRIEF = "JOB: see spending at a glance.\nLAYOUT: bento, 3 columns: a wide revenue tile with an area chart, a tall agenda tile, a coral focus tile.\nPIECES: ...\nHERO: $328.6K at 48px.\nAVOID: a row of identical stat boxes.";
async function* chunks(t, n = 9) { for (let i = 0; i < t.length; i += n) yield t.slice(i, i + n); }

test("design director: briefs flat interfaces, skips text, 3D and quizzes, and never blocks the answer", async () => {
  let seen;
  const stage = createDesignStage({ generateText: async (o) => { seen = o; return BRIEF; } });
  const ui = planByRules(ctx("Build me a dashboard of this month's spending"));
  const out = await runPipeline([stage], { query: "Build me a dashboard of this month's spending", messages: [], plan: ui }, () => {});
  assert.match(out.context, /^DESIGN BRIEF/);
  assert.match(out.context, /bento, 3 columns/);
  assert.equal(out.evidence, "", "the brief is the host's design instruction, not retrieved evidence");
  assert.equal(seen.system, DESIGN_DIRECTOR_SYSTEM);
  assert.match(seen.prompt, /Director's plan: medium (ui|chart)/);

  for (const q of ["hi", "Show a 3D model of a jet engine", "Quiz me on the solar system"]) {
    const plan = planByRules(ctx(q, { capabilities: { scene3d: true, quiz: true, narrate: true, followUps: true } }));
    assert.equal(stage.when({ plan }), false, `no brief for: ${q}`);
  }

  const events = [];
  const slow = createDesignStage({ generateText: () => new Promise(() => {}), timeoutMs: 40 });
  const late = await runPipeline([slow], { query: "dashboard", messages: [], plan: ui }, (e) => events.push(e));
  assert.equal(late.context, ""); assert.ok(events.some((e) => e.id === "design" && e.status === "error"), "a timeout is reported and skipped");
  const junk = await runPipeline([createDesignStage({ generateText: async () => "sure!" })], { query: "dashboard", messages: [], plan: ui }, () => {});
  assert.equal(junk.context, "", "an answer that is not a brief is dropped");
  const long = await runPipeline([createDesignStage({ generateText: async () => `JOB: x\nLAYOUT: y\n${"z".repeat(5000)}`, maxChars: 300 })], { query: "dashboard", messages: [], plan: ui }, () => {});
  assert.ok(long.context.length < 500, "bounded");
});

test("designer option: the brief reaches the writer's system prompt; modules switch it", async () => {
  let system = "";
  const res = createArtifactStreamResponse({
    messages: [{ role: "user", content: "Build me a dashboard of this month's spending" }], mode: "flow", allowScripts: true, designer: true,
    generateText: async (o) => (o.system === DESIGN_DIRECTOR_SYSTEM ? BRIEF : "{}"),
    generateTextStream: async (o) => { system = o.system ?? ""; return chunks("Here it is.\n\n<netra-ui title=\"Spend\"><div class=\"nx-card\">$2,184</div></netra-ui>\n\nDone."); },
    smartIntent: false, review: false, ensureVisual: false,
  });
  const events = []; for await (const e of readArtifactStream(res)) events.push(e);
  assert.ok(events.some((e) => e.type === "stage" && e.id === "design" && e.status === "done"));
  assert.match(system, /DESIGN BRIEF[\s\S]*bento, 3 columns/);

  assert.equal(applyModules({}, MODULE_PRESETS.full).designer, true);
  assert.equal(applyModules({ designer: false }, MODULE_PRESETS.full).designer, false, "a host that said no stays no");
  assert.equal(applyModules({ designer: true }, MODULE_PRESETS.fast).designer, false);
  assert.equal(applyModules({}, resolveModules("full", parseModuleOverrides({ design: { enabled: false } }))).designer, false);
});

test("the design system: think first, live not a mockup, the shape of the data, and no flat recipe", () => {
  const p = buildFlowPrompt({ allowScripts: true, plan: planByRules(ctx("Build me a dashboard of this month's spending")) });
  assert.match(p, /<!-- design: job \| hero \| layout \| how the data is drawn \| what is live -->/);
  assert.match(p, /LIVE, NOT A MOCKUP: everything that looks interactive works/);
  assert.match(p, /ONE data object/);
  assert.match(p, /Paint the first state in markup/);
  assert.match(p, /Never draw a control that does nothing/);
  assert.match(p, /bento of 2-6 tiles of UNEQUAL size/);
  assert.doesNotMatch(p, /pictogram|Quiet, flat and minimal|never as a card or button fill/);
  const noScripts = buildFlowPrompt({ allowScripts: false, plan: planByRules(ctx("Build me a dashboard of this month's spending")) });
  assert.match(noScripts, /scripts are off, so interaction is declarative/);
  // Every section once: no heading appears twice.
  const heads = p.split("\n").map((l) => /^([A-Z][A-Z0-9 ,'()-]{4,}?)(?: \(|:|$)/.exec(l)?.[1]).filter(Boolean);
  assert.equal(new Set(heads).size, heads.length, `duplicate sections: ${heads.join(" | ")}`);
});
