import test from "node:test";
import assert from "node:assert/strict";
import { repairJson, parseLooseJson, coerceToSchema, schemaErrors, closestName } from "../dist/index.js";
import { createSceneTools, openAITools } from "../dist/tools/index.js";

const ok = (text, expected, opts) => {
  const r = repairJson(text, opts);
  assert.equal(r.ok, true, `${JSON.stringify(text)} → ${r.error}`);
  assert.deepEqual(r.value, expected, JSON.stringify(text));
  return r;
};

test("valid JSON takes the fast path with no fixes", () => {
  const r = ok('{"a":[1,2,{"b":null}],"c":"x"}', { a: [1, 2, { b: null }], c: "x" });
  assert.deepEqual(r.fixes, []);
  assert.equal(r.truncated, false);
});

test("code fences, prose and trailing text", () => {
  ok('Here you go:\n```json\n{"patches": []}\n```\nLet me know!', { patches: [] });
  ok("```\n[1, 2]\n```", [1, 2]);
  ok('Sure! {"a": 1} Hope that helps.', { a: 1 });
  ok('Notes [1] and [2] apply. {"summary": "ok", "patches": [{"op": "move"}]}', { summary: "ok", patches: [{ op: "move" }] });
  ok('Notes [1] first. {"a": 1}', { a: 1 }, { expect: "object" });
  const r = ok('```json\n{"a": 1,}\n```', { a: 1 });
  assert.ok(r.fixes.includes("removed code fences"));
});

test("JavaScript and Python habits", () => {
  ok("{a: 1, 'b': 'two', c: [1, 2, 3,],}", { a: 1, b: "two", c: [1, 2, 3] });
  ok('{"a": True, "b": False, "c": None}', { a: true, b: false, c: null });
  ok('{"a": NaN, "b": Infinity, "c": -Infinity, "d": undefined}', { a: null, b: null, c: null, d: null });
  ok('{\n  // the id\n  "id": "x", /* block */ "n": 2 # trailing\n}', { id: "x", n: 2 });
  ok('{"n": +5, "m": .5, "k": 5., "h": 0x1F, "z": 007}', { n: 5, m: 0.5, k: 5, h: 31, z: 7 });
  ok("{“a”: “curly”}", { a: "curly" });
  ok('{"op" = "move"}', { op: "move" });
});

test("missing commas, colons and mismatched brackets", () => {
  ok('{"a": 1 "b": 2}', { a: 1, b: 2 });
  ok('[{"a": 1} {"b": 2}]', [{ a: 1 }, { b: 2 }]);
  ok('["x" "y"]', ["x", "y"]);
  ok('{"a" 1}', { a: 1 });
  ok('{"a": [1, 2}', { a: [1, 2] });
  ok('{"a": {"b": 1]}', { a: { b: 1 } });
  ok('{"a": 1,, "b": 2}', { a: 1, b: 2 });
});

test("strings: raw newlines, bad escapes, unescaped inner quotes", () => {
  ok('{"s": "line one\nline two"}', { s: "line one\nline two" });
  ok('{"s": "it\\\'s \\x41 ok"}', { s: "it's A ok" });
  ok('{"summary": "He said "hi" today", "n": 1}', { summary: 'He said "hi" today', n: 1 });
  ok('{"s": "\\u00e9t\\u00e9"}', { s: "été" });
});

test("truncated output is closed, unfinished fields are dropped", () => {
  let r = ok('{"patches": [{"op": "move", "id": "a", "by": [1, 0, 0]}, {"op": "upd', { patches: [{ op: "move", id: "a", by: [1, 0, 0] }, { op: "upd" }] });
  assert.equal(r.truncated, true);
  r = ok('{"a": 1, "b":', { a: 1 });
  assert.equal(r.truncated, true);
  ok('{"a": 1, "b"', { a: 1 });
  ok('{"a": [1, 2', { a: [1, 2] });
  ok('{"done": tr', { done: true });
  ok('{"a": {"b": {"c": "deep', { a: { b: { c: "deep" } } });
});

test("double-encoded JSON and bare words", () => {
  ok('"{\\"a\\": 1}"', { a: 1 }, { expect: "object" });
  assert.equal(repairJson('"{\\"a\\": 1}"').value, '{"a": 1}', "a JSON string stays a string unless an object is expected");
  ok("{op: move, id: wheel}", { op: "move", id: "wheel" });
  ok('{"size": 12px}', { size: "12px" });
});

test("never throws, rejects non-JSON, and keeps __proto__ inert", () => {
  for (const bad of ["", "   ", "no json here", "{", "[", "}", "```", "\u0000\u0001", "{{{{{{", "]]]]", "'"]) {
    const r = repairJson(bad);
    assert.equal(typeof r.ok, "boolean");
  }
  assert.equal(repairJson("no json here").ok, false);
  assert.equal(repairJson("[1]", { expect: "object" }).ok, false);
  const r = repairJson('{"__proto__": {"polluted": true}, a: 1}');
  assert.equal(r.ok, true);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf(r.value), Object.prototype);
  assert.equal(r.value.__proto__.polluted, true);
  assert.equal(repairJson("[".repeat(400)).ok, false, "depth limit");
  assert.deepEqual(parseLooseJson("garbage", { fallback: true }), { fallback: true });
});

test("random mutations of valid JSON never throw", () => {
  const base = JSON.stringify({ patches: [{ op: "update", id: "rotor", set: { color: "#ff7711", anim: { type: "spin", axis: "y", speed: 2 } } }, { op: "move", id: "hub", by: [0, 1.5, -2] }], summary: "Spin the rotor, lift the hub" });
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const junk = ['"', "'", ",", "{", "}", "[", "]", ":", "\n", "//", "/*", "\\", "```", "True", "x"];
  let recovered = 0;
  for (let n = 0; n < 1500; n++) {
    let s = base;
    const edits = 1 + Math.floor(rand() * 3);
    for (let e = 0; e < edits; e++) {
      const at = Math.floor(rand() * s.length);
      const kind = rand();
      s = kind < 0.33 ? s.slice(0, at) + s.slice(at + 1) : kind < 0.66 ? s.slice(0, at) + junk[Math.floor(rand() * junk.length)] + s.slice(at) : s.slice(0, at);
    }
    const r = repairJson(s);
    if (r.ok) recovered++;
  }
  assert.ok(recovered > 1300, `recovered ${recovered}/1500`);
});

const vec = { type: "array", items: { type: "number" }, minItems: 3, maxItems: 3 };
const schema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "pos"],
  properties: {
    id: { type: "string" },
    sceneId: { type: "string" },
    pos: vec,
    count: { type: "integer", minimum: 1, maximum: 10 },
    on: { type: "boolean" },
    axis: { enum: ["x", "y", "z", "self"] },
    tags: { type: "array", items: { type: "string" } },
    mode: { type: "string", default: "fast" },
    nested: { type: "object", properties: { n: { type: "number" } } },
  },
};

test("coerceToSchema repairs common tool-call mistakes and reports each fix", () => {
  const { value, fixes } = coerceToSchema({ id: 42, scene_id: "s1", pos: { x: 1, y: "2", z: 3 }, count: "3.6", on: "yes", axis: "Y", tags: "solo", nested: '{"n": "5"}', extra: 1, mode: null }, schema);
  assert.deepEqual(value, { id: "42", sceneId: "s1", pos: [1, 2, 3], count: 4, on: true, axis: "y", tags: ["solo"], nested: { n: 5 } });
  assert.deepEqual(schemaErrors(schema, value), []);
  for (const word of ["renamed", "vector", "rounded", "dropped unknown field", "removed empty optional field", "wrapped a single value"]) assert.ok(fixes.some((f) => f.includes(word)), `${word} in ${fixes.join(" | ")}`);
  assert.deepEqual(coerceToSchema({ id: "a", pos: "1, 2, 3" }, schema).value.pos, [1, 2, 3]);
  assert.deepEqual(coerceToSchema({ id: "a", pos: "[1,2,3]" }, schema).value.pos, [1, 2, 3]);
  assert.equal(coerceToSchema({ id: "a", pos: [0, 0, 0], count: 99 }, schema).value.count, 10);
  // A required value with no default is never invented.
  assert.deepEqual(schemaErrors(schema, coerceToSchema({ pos: [0, 0, 0] }, schema).value), ["Missing $.id"]);
});

test("schemaErrors explain what to send", () => {
  const errs = schemaErrors(schema, { id: "a", pos: [1, 2], axis: "w", bogus: 1 }, "args", 8);
  assert.ok(errs.some((e) => /Invalid count args\.pos: 2 items, expected 3\.\.3/.test(e)), errs.join("\n"));
  assert.ok(errs.some((e) => /Unknown args\.axis: expected one of "x", "y", "z", "self"; got "w"/.test(e)), errs.join("\n"));
  assert.ok(errs.some((e) => /Unexpected args\.bogus: known fields are id, sceneId, pos/.test(e)), errs.join("\n"));
  const union = { oneOf: [{ type: "object", properties: { op: { const: "move" }, by: vec }, required: ["op", "by"] }, { type: "object", properties: { op: { const: "spin" }, speed: { type: "number" } }, required: ["op"] }] };
  assert.match(schemaErrors(union, { op: "warp" })[0], /Unknown \$\.op: expected one of "move", "spin"; got "warp"/);
  assert.match(schemaErrors(union, { op: "move", by: [1] })[0], /Invalid count \$\.by/);
  assert.deepEqual(coerceToSchema({ op: "Move", by: "1 0 0" }, union).value, { op: "move", by: [1, 0, 0] });
  assert.equal(closestName("scene_pach", ["scene_patch", "scene_read"]), "scene_patch");
  assert.equal(closestName("read", ["scene_patch", "scene_read"], "scene_"), "scene_read");
  assert.equal(closestName("zzzzzzzz", ["scene_patch"]), undefined);
});

test("scene tools accept sloppy agent calls and say what they repaired", () => {
  const tools = createSceneTools();
  const scene = { parts: [{ id: "hub", type: "cylinder", pos: [0, 1, 0], size: [1, 0.4, 1], color: "#888888" }, { id: "blade", type: "box", parent: "hub", pos: [1, 0, 0], size: [1.6, 0.05, 0.3], color: "#dddddd" }] };
  // Arguments as JSON text, with a code fence and a trailing comma.
  let r = tools.call("scene_create", "```json\n" + JSON.stringify({ scene }).replace(/}$/, ",}") + "\n```");
  assert.equal(r.ok, true, r.error);
  // Tool name without its prefix, stringified vector, a field in the wrong case.
  r = tools.call("patch", { Patches: [{ op: "move", id: "hub", by: "0, 1, 0" }], revision: String(r.revision) });
  assert.equal(r.ok, true, r.error);
  assert.ok(r.repaired.some((f) => f.includes("renamed")), JSON.stringify(r.repaired));
  assert.ok(r.repaired.some((f) => f.includes("number list")), JSON.stringify(r.repaired));
  assert.deepEqual(tools.snapshot.parts.find((p) => p.id === "hub").pos, [0, 2, 0]);
  // A vector given as {x,y,z} and an op in title case.
  r = tools.call("scene_patch", { patches: [{ op: "Move", id: "hub", by: { x: 0, y: -1, z: 0 } }], revision: r.revision });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(tools.snapshot.parts.find((p) => p.id === "hub").pos, [0, 1, 0]);
  // Typos get a suggestion instead of a silent run.
  r = tools.call("scene_pach", { patches: [], revision: r.revision });
  assert.equal(r.ok, false);
  assert.match(r.error, /Did you mean scene_patch\?/);
  // Errors name the field and the allowed values.
  r = tools.call("scene_patch", { patches: [{ op: "teleport", id: "hub" }], revision: 3 });
  assert.equal(r.ok, false);
  assert.match(r.error, /expected one of "add", "duplicate"/);
  assert.ok(openAITools.length > 5);
});
