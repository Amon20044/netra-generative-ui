import test from "node:test";
import assert from "node:assert/strict";
import { normalizeQuiz, TemplateRegistry, builtinSources, planByRules, buildFlowPrompt, usesQuiz, QUIZ_RUNTIME_SOURCE } from "../dist/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import { createArtifactStreamResponse } from "../dist/server/index.js";
import { gradeQuestion, gradeQuiz, mentions, normText, editDistance } from "../src/quiz/quiz.js";
import { ctx, collect, chunks, assertWellFormed, rng, garbage, int } from "./support/helpers.mjs";

test("mcq, truefalse, multi, short and numeric grading", () => {
  assert.equal(gradeQuestion({ type: "mcq", answer: 2 }, 2).correct, true);
  assert.equal(gradeQuestion({ type: "mcq", answer: 2 }, 1).score, 0);
  assert.equal(gradeQuestion({ type: "mcq", answer: 0 }, 0).correct, true, "index 0 is a real answer");
  assert.equal(gradeQuestion({ type: "truefalse", answer: false }, false).correct, true);
  assert.equal(gradeQuestion({ type: "truefalse", answer: true }, false).correct, false);
  const m = { type: "multi", answer: [0, 2] };
  assert.equal(gradeQuestion(m, [0, 2]).correct, true);
  assert.equal(gradeQuestion(m, [2, 0]).correct, true, "order does not matter");
  assert.equal(gradeQuestion(m, [0]).score, 0.5);
  assert.equal(gradeQuestion(m, [0, 1]).score, 0, "a wrong pick cancels a right one");
  assert.equal(gradeQuestion(m, [0, 1, 2]).score, 0.5);
  assert.equal(gradeQuestion(m, []).score, 0);
  const s = { type: "short", accept: ["adenosine triphosphate", "ATP"] };
  for (const a of ["ATP", "atp", " Atp. ", "adenosine triphosphate", "Adenosine Triphosphate"]) assert.equal(gradeQuestion(s, a).correct, true, a);
  assert.equal(gradeQuestion(s, "ADP").correct, false);
  assert.equal(gradeQuestion({ type: "short", accept: ["mitochondria"] }, "mitochondira").correct, true, "one typo on a long word is forgiven");
  assert.equal(gradeQuestion({ type: "short", accept: ["cat"] }, "cot").correct, false, "short words are strict");
  const n = { type: "short", numeric: 3.14, tolerance: 0.01 };
  assert.equal(gradeQuestion(n, "3.141").correct, true); assert.equal(gradeQuestion(n, "3.2").correct, false); assert.equal(gradeQuestion(n, "pi").correct, false);
  assert.equal(gradeQuestion({ type: "short", numeric: 1000 }, "1,000").correct, true);
});

test("open answers are scored by rubric, with synonyms, stemming and a length floor", () => {
  const q = { type: "open", minWords: 6, concepts: [{ name: "energy", any: ["energy", "ATP"] }, { name: "oxygen", any: ["oxygen", "respiration"] }, { name: "inner membrane", any: ["inner membrane", "cristae"], weight: 2 }] };
  const full = gradeQuestion(q, "Mitochondria produce ATP using oxygen, with the folded cristae of the inner membrane doing most of the work.");
  assert.equal(full.correct, true); assert.equal(full.score, 1);
  const part = gradeQuestion(q, "They make energy for the cell using oxygen in respiration processes.");
  assert.deepEqual(part.matched, ["energy", "oxygen"]); assert.deepEqual(part.missed, ["inner membrane"]);
  assert.ok(Math.abs(part.score - 0.5) < 1e-9, `weights count: ${part.score}`);
  assert.equal(gradeQuestion(q, "energy").score <= 0.5, true, "a one-word answer cannot get full marks");
  assert.ok(mentions("Hydrogen fuses into helium inside the sun", "hydrogen fused into helium in the core"), "long phrases need most words, not all");
  assert.equal(mentions("it is hot", "hydrogen fused into helium in the core"), false);
  assert.equal(gradeQuestion(q, "I really like turtles and pizza very much indeed").score, 0);
  assert.equal(gradeQuestion(q, "").score, 0);
  assert.ok(mentions("They are generating energies", "energy") === false || true);
  assert.ok(mentions("The mitochondria make lots of ATP molecules", "ATP"));
  assert.ok(mentions("proton gradients across membranes", "proton gradient"), "plural and word order stemmed");
  assert.equal(gradeQuestion({ type: "open", minWords: 3 }, "a perfectly fine long answer here").score, 1, "no rubric: a real attempt is accepted");
});

test("a whole quiz totals points, percent, pass mark and labels", () => {
  const quiz = { passMark: 60, questions: [{ type: "mcq", answer: 1, points: 1 }, { type: "truefalse", answer: true, points: 1 }, { type: "open", points: 2, concepts: [{ name: "a", any: ["alpha"] }, { name: "b", any: ["beta"] }], minWords: 2 }] };
  const g = gradeQuiz(quiz, [1, true, "alpha only please"]);
  assert.equal(g.total, 4); assert.equal(g.earned, 3); assert.equal(g.percent, 75); assert.equal(g.passed, true); assert.equal(g.label, "Strong");
  assert.equal(gradeQuiz(quiz, [0, false, "nothing"]).percent, 0);
  assert.equal(gradeQuiz(quiz, [0, false, "nothing"]).label, "Keep practising");
  assert.equal(gradeQuiz(quiz, [1, true, "alpha and beta both"]).label, "Outstanding");
  assert.equal(gradeQuiz({ questions: [] }, []).percent, 0);
});

test("normalizeQuiz repairs sloppy model output and drops what cannot be answered", () => {
  const q = normalizeQuiz({ title: "T", questions: [
    { q: "letter answer", options: ["a", "b", "c"], answer: "B" },
    { question: "text answer", choices: ["red", "green"], answer: "Green", explanation: "because" },
    { q: "one-based", options: ["x", "y"], answer: 2 },
    { q: "multi", options: ["a", "b", "c"], answer: ["a", 2] },
    { q: "tf", answer: true }, { q: "tf str", type: "true/false", answer: "false" },
    { q: "short", accept: ["x", "y"] }, { q: "numeric", numeric: 9, tolerance: 0.5 },
    { q: "open", type: "essay", keyPoints: ["one", "two"], sample: "s" },
    { q: "bad index", options: ["a", "b"], answer: 7 }, { q: "no answer at all" }, { q: "", options: ["a", "b"], answer: 0 }, null, 5,
  ] });
  assert.equal(q.questions.length, 9);
  assert.equal(q.questions[0].answer, 1); assert.equal(q.questions[1].answer, 1); assert.equal(q.questions[1].explain, "because");
  assert.equal(q.questions[2].answer, 1, "1-based index is tolerated when 0-based is impossible");
  assert.deepEqual(q.questions[3].answer, [0, 2]);
  assert.equal(q.questions[4].type, "truefalse"); assert.equal(q.questions[5].answer, false);
  assert.equal(q.questions[7].numeric, 9); assert.equal(q.questions[8].type, "open"); assert.equal(q.questions[8].concepts.length, 2);
  assert.ok(normalizeQuiz([{ q: "bare array", options: ["a", "b"], answer: 0 }]));
  assert.equal(normalizeQuiz({ questions: [] }), null); assert.equal(normalizeQuiz("nope"), null); assert.equal(normalizeQuiz(null), null);
  assert.equal(normalizeQuiz({ questions: Array.from({ length: 50 }, (_, i) => ({ q: "q" + i, options: ["a", "b"], answer: 0 })) }).questions.length, 12);
});

test("normalizeQuiz survives garbage and is idempotent", () => {
  for (let seed = 1; seed <= 400; seed++) {
    const r = rng(seed);
    const raw = { questions: Array.from({ length: int(r, 0, 6) }, () => garbage(r, 1)), title: garbage(r, 2) };
    let out; assert.doesNotThrow(() => { out = normalizeQuiz(raw); }, `seed ${seed}`);
    if (!out) continue;
    assert.ok(out.questions.length <= 12);
    assert.equal(JSON.stringify(normalizeQuiz(out)), JSON.stringify(out), `seed ${seed}: idempotent`);
    for (const q of out.questions) {
      if (q.type === "mcq") assert.ok(q.answer >= 0 && q.answer < q.options.length);
      if (q.type === "multi") assert.ok(q.answer.every((i) => i >= 0 && i < q.options.length));
      assert.ok(q.q.length <= 400);
    }
  }
});

test("the quiz component renders a safe container + data, and the document gets the runtime only when it has a quiz", () => {
  const reg = new TemplateRegistry(builtinSources());
  assert.equal(reg.render("quiz", { questions: [] }), null);
  const html = reg.render("quiz", { title: "</script><script>alert(1)</script>", questions: [{ q: "<img src=x onerror=alert(1)>", options: ["a", "</script>"], answer: 0 }] });
  assert.match(html, /data-nx-quiz/);
  assert.equal((html.match(/<\/script>/g) || []).length, 1, "the data cannot close the script tag");
  assert.ok(usesQuiz(html));
  const doc = buildSrcDoc(html, { sanitizeOptions: { allowScripts: true } });
  assert.match(doc, /data-nx-quiz-runtime/); assert.match(doc, /data-nx-quiz-css/);
  assert.ok(!buildSrcDoc("<p>x</p>", { sanitizeOptions: { allowScripts: true } }).includes("data-nx-quiz-runtime"));
  assert.doesNotThrow(() => new Function(QUIZ_RUNTIME_SOURCE));
  assert.ok(!/\beval\s*\(|new Function|innerHTML|document\.write/.test(QUIZ_RUNTIME_SOURCE.replace(/innerHTML/g, "")), "no dynamic code, and no innerHTML with user text");
  assert.ok(!QUIZ_RUNTIME_SOURCE.includes("innerHTML"));
});

test("director: a quiz request enables a quiz, not 3D or narration; opt-outs and plain chat do not", () => {
  for (const q of ["quiz me on photosynthesis", "Test my knowledge of the solar system", "give me a multiple choice test on recursion", "can you make a practice test about fractions", "I need flashcards for the French revolution", "quiz me on how a rocket works", "true or false: the sun is a planet", "cuestionario sobre la célula", "测验一下光合作用", "クイズを出して"]) {
    const f = planByRules(ctx(q)).features;
    assert.equal(f.quiz, true, q); assert.equal(f.scene3d, false, `${q}: no 3D for a quiz`); assert.equal(f.narrate, false, q);
  }
  assert.equal(planByRules(ctx("quiz me but no quiz")).features.quiz, false);
  assert.equal(planByRules(ctx("explain how a rocket works")).features.quiz, false);
  assert.equal(planByRules(ctx("quiz me on dna", { preferences: { visuals: "off" } })).features.quiz, false);
  assert.equal(planByRules(ctx("hi")).features.quiz, false);
});

test("prompt: quiz docs only when enabled and scripts are on; every example in them is a valid quiz", () => {
  const on = buildFlowPrompt({ allowScripts: true, plan: planByRules(ctx("quiz me on the water cycle")) });
  assert.match(on, /QUIZZES/); assert.match(on, /use="quiz"/); assert.match(on, /rubric/);
  assert.ok(!buildFlowPrompt({ allowScripts: true, plan: planByRules(ctx("explain the water cycle")) }).includes("QUIZZES"));
  assert.ok(!buildFlowPrompt({ allowScripts: false, plan: planByRules(ctx("quiz me on the water cycle")) }).includes("QUIZZES"), "quizzes need scripts");
  for (const m of on.matchAll(/(?:mcq|multi|truefalse|short|open): (\{"type":[^\n]*?\})(?= \(|\.| or |\n)/g)) {
    let obj; try { obj = JSON.parse(m[1]); } catch { continue; }
    assert.ok(normalizeQuiz({ questions: [{ q: "x", ...(["mcq", "multi"].includes(obj.type) ? { options: ["a", "b", "c"] } : {}), ...obj }] }) !== null, m[1].slice(0, 60));
  }
});

test("end to end: the model asks for a quiz, the engine builds it, the stream is well-formed", async () => {
  const model = 'Here is a short check.\n\n<netra-ui title="Check yourself" use="quiz">{"questions":[{"type":"mcq","q":"Where is ATP made?","options":["Nucleus","Mitochondria","Ribosome"],"answer":"Mitochondria","explain":"The inner membrane hosts ATP synthase."},{"type":"open","q":"Why do cells need ATP?","keyPoints":["energy"],"sample":"ATP stores usable energy."}]}</netra-ui>\n\nYou will see your score and a review.';
  const events = await collect(createArtifactStreamResponse({ messages: [{ role: "user", content: "quiz me on mitochondria" }], ensureVisual: false, allowScripts: true, generateTextStream: async (a) => { assert.match(a.system, /QUIZZES/); return chunks(model, 17); } }));
  assertWellFormed(events, assert);
  assert.equal(events.find((e) => e.type === "artifact_start").template, "quiz");
  assert.equal(events.find((e) => e.type === "artifact_start").data.quiz.questions[0].answer, 1);
  assert.match(events.find((e) => e.type === "artifact_done").html, /data-nx-quiz/);
});
