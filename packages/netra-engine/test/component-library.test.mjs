import test from "node:test";
import assert from "node:assert/strict";
import { ComponentLibrary } from "../dist/client/index.js";

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const CARD = '<div class="nx-card"><div class="nx-h3">{{title}}</div><p>{{amount | currency}} spent on groceries and rent this month</p></div>';

test("component library: keeps what the model designs, finds it again by meaning, across sessions", () => {
  const storage = memory();
  let t = 1000;
  const lib = new ComponentLibrary({ storage, now: () => t });
  lib.add("spend-card", CARD, { title: "Monthly spending", query: "show my budget for groceries" });
  lib.add("planet-card", '<div class="nx-card">{{name}} orbit radius</div>', { query: "tell me about planets" });
  assert.deepEqual(Object.keys(lib.relevant("how much did I spend on groceries?")), ["spend-card"]);
  assert.deepEqual(Object.keys(lib.relevant("planets of the solar system")), ["planet-card"]);
  assert.deepEqual(lib.relevant("write me a haiku"), {}, "nothing unrelated is offered");
  // a new session on the same device
  const again = new ComponentLibrary({ storage, now: () => t });
  assert.equal(again.size, 2);
  assert.equal(again.relevant("my monthly spending")["spend-card"], CARD);
  // bounded, LRU, and junk ignored
  const small = new ComponentLibrary({ storage: memory(), max: 2, now: () => ++t });
  small.add("a-card", "<b>spend {{x}}</b>"); small.add("b-card", "<b>spend {{y}}</b>"); small.touch("a-card"); small.add("c-card", "<b>spend {{z}}</b>");
  assert.deepEqual(small.list().map((c) => c.id).sort(), ["a-card", "c-card"]);
  small.add("Bad Id!", "<b>x</b>"); small.add("huge", "x".repeat(20_000));
  assert.equal(small.has("Bad Id!") || small.has("huge"), false);
  assert.ok(Object.keys(small.relevant("spend", { limit: 1 })).length === 1);
  assert.ok(Object.keys(new ComponentLibrary({ storage: { getItem: () => "{broken", setItem() {} } }).relevant("x")).length === 0, "a broken store starts empty");
});
