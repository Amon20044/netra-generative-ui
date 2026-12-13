import test from "node:test";
import assert from "node:assert/strict";
import {
  STYLE_PRESETS,
  STYLE_PRESET_IDS,
  getStylePreset,
  listStylePresets,
  resolveStyle,
  defineStylePreset,
  PRIMITIVES_CSS,
  PRIMITIVE_CLASSES,
  PRIMITIVES_PROMPT,
  usesPrimitives,
  buildHtmlArtifactPrompt,
} from "../dist/index.js";
import { buildSrcDoc } from "../dist/iframe/index.js";
import {
  streamHtmlArtifactFromTextStream,
  autoSnapshotInterval,
  resolveServerConfig,
} from "../dist/server/index.js";

test("every built-in preset is complete and has a stable id", () => {
  assert.ok(STYLE_PRESET_IDS.length >= 8);
  for (const preset of listStylePresets()) {
    assert.equal(STYLE_PRESETS[preset.id], preset);
    assert.ok(preset.label && preset.description);
    assert.equal(preset.swatch.length, 3);
    for (const key of ["background", "foreground", "primary", "accent", "border", "surface", "radius", "fontFamily"]) {
      assert.ok(preset.theme[key], `${preset.id}.theme.${key}`);
    }
    assert.ok(preset.styleProfile.aesthetic && preset.styleProfile.colorScheme);
    assert.equal(preset.theme.colorScheme, preset.styleProfile.colorScheme);
  }
});

test("presets are frozen and lookups reject unknown / prototype keys", () => {
  assert.throws(() => { "use strict"; STYLE_PRESETS.aurora = null; });
  assert.equal(getStylePreset("nope"), undefined);
  assert.equal(getStylePreset("__proto__"), undefined);
  assert.equal(getStylePreset("toString"), undefined);
  assert.equal(getStylePreset(undefined), undefined);
});

test("resolveStyle lets explicit fields win and concatenates notes", () => {
  const out = resolveStyle({
    preset: "paper",
    styleProfile: { density: "compact" },
    theme: { primary: "#123456", notes: "Keep it short." },
  });
  assert.equal(out.styleProfile.density, "compact");
  assert.equal(out.styleProfile.aesthetic, "editorial");
  assert.equal(out.theme.primary, "#123456");
  assert.equal(out.theme.background, STYLE_PRESETS.paper.theme.background);
  assert.match(out.theme.notes, /Warm paper.*Keep it short\./);
  assert.equal(out.preset.id, "paper");

  const unknown = resolveStyle({ preset: "nope", theme: { primary: "red" } });
  assert.equal(unknown.preset, undefined);
  assert.equal(unknown.theme.primary, "red");

  const custom = defineStylePreset({ ...STYLE_PRESETS.graphite, id: "mine" });
  assert.equal(resolveStyle({ preset: custom }).preset.id, "mine");
});

test("primitives CSS is zero-specificity and covers every advertised class", () => {
  for (const name of PRIMITIVE_CLASSES) {
    assert.ok(PRIMITIVES_CSS.includes(`.${name}`), `.${name} missing from CSS`);
    assert.ok(PRIMITIVES_PROMPT.includes(name), `${name} missing from prompt`);
  }
  // Every top-level rule except @media and the token layer must use :where().
  const rules = PRIMITIVES_CSS.split("\n").filter((l) => l.startsWith(".nx-") || l.startsWith(":"));
  for (const rule of rules) assert.ok(rule.startsWith(":where("), rule.slice(0, 40));
});

test("srcdoc injects the kit only when nx- classes are used, once, and can be disabled", () => {
  const plain = buildSrcDoc("<main><h1>Hi</h1></main>");
  assert.equal(plain.includes("data-nx-primitives"), false);
  const used = buildSrcDoc('<main class="nx-page"><h1 class="nx-h1">Hi</h1></main>');
  assert.equal(used.split("data-nx-primitives").length - 1, 1);
  assert.ok(usesPrimitives('<p class="nx-card">'));
  const off = buildSrcDoc('<main class="nx-page"></main>', { primitives: false });
  assert.equal(off.includes("data-nx-primitives"), false);
});

test("sanitizer keeps nx- classes", () => {
  const doc = buildSrcDoc('<div class="nx-card nx-stack"><button class="nx-btn">Go</button></div>');
  assert.match(doc, /class="nx-card nx-stack"/);
  assert.match(doc, /class="nx-btn"/);
});

test("prompt teaches the kit only when asked, and never contradicts it", () => {
  const off = buildHtmlArtifactPrompt();
  assert.equal(off.includes("UI KIT"), false);
  assert.match(off, /Never rely on class CSS for the initial usable layout\./);
  const on = buildHtmlArtifactPrompt({ primitives: true });
  assert.match(on, /UI KIT/);
  // The blanket "never rely on class CSS" ban must be replaced, not left beside the kit.
  assert.equal(on.includes("Never rely on class CSS for the initial usable layout."), false);
  assert.match(on, /except for what a UI KIT/);
  // The output template's own "inline style for every critical choice" line must also yield to the kit.
  assert.equal(on.includes('Use inline style="" for every critical layout'), false);
  assert.match(on, /Build layout, spacing, surfaces, type and controls from the UI KIT/);
  assert.match(off, /Use inline style="" for every critical layout/);
  // Kit rule sits right after the styling model so the two read as one instruction.
  assert.ok(on.indexOf("STYLING MODEL") < on.indexOf("UI KIT (pre-styled") && on.indexOf("UI KIT (pre-styled") < on.indexOf("STREAM-FRIENDLY OUTPUT"), "ordering");
});

test("server config resolves presets, keeps the kit opt-in and snapshots on auto", () => {
  const base = { messages: [], generateTextStream: async function* () {} };
  const plain = resolveServerConfig(base);
  assert.equal(plain.primitives, false);
  assert.equal(plain.explicitStyle, false);
  assert.equal(plain.snapshotIntervalMs, "auto");
  assert.equal(plain.htmlSystemPrompt.includes("UI KIT"), false);

  const styled = resolveServerConfig({ ...base, stylePreset: "terminal" });
  assert.equal(styled.explicitStyle, true);
  assert.equal(styled.theme.primary, STYLE_PRESETS.terminal.theme.primary);
  assert.equal(styled.styleProfile.font, "mono");
  assert.equal(styled.htmlSystemPrompt.includes("UI KIT"), false);
  assert.match(styled.htmlSystemPrompt, /#4ade80/);

  const kit = resolveServerConfig({ ...base, primitives: true });
  assert.equal(kit.primitives, true);
  assert.match(kit.htmlSystemPrompt, /UI KIT/);
});

test("autoSnapshotInterval grows with size and is bounded", () => {
  assert.equal(autoSnapshotInterval(0), 250);
  assert.equal(autoSnapshotInterval(20_000), 1000);
  assert.equal(autoSnapshotInterval(10_000_000), 1500);
});

async function* chunks(parts, delay = 0) {
  for (const part of parts) {
    if (delay) await new Promise((r) => setTimeout(r, delay));
    yield part;
  }
}
const sanitize = { allowForms: true, allowScripts: false, allowInlineStyles: true, allowStyleTags: true, allowSvg: true, allowExternalFonts: false, allowVideoEmbeds: false, allowModuleImports: false };

test("auto cadence coalesces bursts, never sends a snapshot after done, and keeps the final HTML exact", async () => {
  const parts = ['<assistant_message>x</assistant_message><html_artifact title="T"><!DOCTYPE html><html><body>'];
  for (let i = 0; i < 200; i++) parts.push(`<p>row ${i}</p>`);
  parts.push("</body></html></html_artifact>");
  const events = [];
  const result = await streamHtmlArtifactFromTextStream(
    { sanitize, snapshotIntervalMs: "auto", textStream: chunks(parts) },
    (e) => events.push(e),
  );
  const snaps = events.filter((e) => e.type === "artifact_snapshot");
  assert.ok(snaps.length < 20, `expected coalescing, got ${snaps.length}`);
  const doneIndex = events.findIndex((e) => e.type === "artifact_done");
  assert.ok(doneIndex > 0);
  assert.equal(events.slice(doneIndex + 1).some((e) => e.type === "artifact_snapshot"), false);
  assert.match(result.finalHtml, /row 199/);
});

test("a trailing snapshot covers a pause in the model output", async () => {
  const events = [];
  const stream = (async function* () {
    yield '<assistant_message>x</assistant_message><html_artifact title="T"><!DOCTYPE html><html><body><p>one</p>';
    yield "<p>two</p>";
    await new Promise((r) => setTimeout(r, 400));
    yield "</body></html></html_artifact>";
  })();
  await streamHtmlArtifactFromTextStream(
    { sanitize, snapshotIntervalMs: 60, textStream: stream },
    (e) => events.push(e),
  );
  const snaps = events.filter((e) => e.type === "artifact_snapshot");
  assert.ok(snaps.some((e) => /two/.test(e.html ?? e.snapshot ?? JSON.stringify(e))), "trailing snapshot should include the last pre-pause delta");
});

import { ArtifactRequestError } from "../dist/index.js";

test("ArtifactRequestError reads the server message, code and retry hints", async () => {
  const limited = await ArtifactRequestError.fromResponse(
    Response.json(
      { error: "Slow down.", code: "rate_limited", retryAfter: 41.2, resetAt: 1234 },
      { status: 429 },
    ),
  );
  assert.equal(limited.message, "Slow down.");
  assert.equal(limited.status, 429);
  assert.equal(limited.serverCode, "rate_limited");
  assert.equal(limited.retryAfterSec, 42);
  assert.equal(limited.resetAt, 1234);
  assert.equal(limited.retryable, true);

  const header = await ArtifactRequestError.fromResponse(
    new Response("upstream down", { status: 503, headers: { "Retry-After": "7" } }),
  );
  assert.equal(header.message, "Request failed with status 503");
  assert.equal(header.retryAfterSec, 7);
  assert.equal(header.retryable, true);

  const bad = await ArtifactRequestError.fromResponse(new Response("", { status: 400 }));
  assert.equal(bad.retryable, false);
});
