import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveIcon } from "../dist/icons/index.js";
import { MEANING_ICONS, uiMeaning } from "../dist/uikit/meaning.js";
import { renderUi } from "../dist/uikit/index.js";

test("every icon the title inference can return exists in the core set", () => {
  const missing = MEANING_ICONS.filter((n) => n !== "lungs" && !resolveIcon(n).exact); // lungs is drawn inline
  assert.deepEqual(missing, []);
});

test("common flowchart titles get a real icon", () => {
  for (const [title, icon] of [["Ticket arrives", "inbox"], ["Triage", "funnel"], ["Assign to an agent", "user-plus"], ["Escalate to engineering", "trending-up"], ["Fix shipped", "wrench"], ["Payments", "credit-card"], ["Deploying", "rocket"]]) {
    assert.equal(uiMeaning(title).icon, icon, title);
  }
});

test("a flowchart box never falls back to a letter", () => {
  const html = renderUi({ type: "Flowchart", nodes: ["Zorp", "Quux", "Blarg", "Fnord"], edges: ["Zorp>Quux", "Zorp>Blarg", "Quux>Fnord"] });
  assert.doesNotMatch(html, /<text x="12" y="17"/);
});
