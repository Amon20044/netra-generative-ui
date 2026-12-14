// Text and surfaces must agree on light or dark. The base token layer and the component kit both switch with the
// page's colour scheme, and a host theme that does not name a scheme gets one from its own colours.
import test from "node:test";
import assert from "node:assert/strict";
import { buildSrcDoc, themeToCss, themeScheme } from "../dist/iframe/iframeSrcDoc.js";
import { PRIMITIVES_CSS } from "../dist/styles/primitives.js";

test("with no theme, the base text and background colours follow the colour scheme, like the kit's panels", () => {
  const fg = /--nx-fg:([^;]+);/.exec(PRIMITIVES_CSS)?.[1] ?? "";
  const bg = /--nx-bg:([^;]+);/.exec(PRIMITIVES_CSS)?.[1] ?? "";
  assert.match(fg, /light-dark\(/, "text colour switches with the scheme");
  assert.match(bg, /light-dark\(/, "background switches with the scheme");
  assert.match(fg, /var\(--foreground/, "a host foreground still wins");
});

test("a theme's scheme: named, read from the background, or read from the text colour", () => {
  assert.equal(themeScheme(undefined), undefined);
  assert.equal(themeScheme({ colorScheme: "light", background: "#000" }), "light", "a named scheme is taken at its word");
  assert.equal(themeScheme({ background: "#121212" }), "dark");
  assert.equal(themeScheme({ background: "#fafafa" }), "light");
  assert.equal(themeScheme({ background: "rgb(30, 30, 40)" }), "dark");
  assert.equal(themeScheme({ background: "rgba(250,250,250,0.9)" }), "light");
  assert.equal(themeScheme({ foreground: "#ececec" }), "dark", "light text means a dark surface");
  assert.equal(themeScheme({ foreground: "#1d1d1f" }), "light");
  assert.equal(themeScheme({ background: "oklch(0.2 0 0)" }), undefined, "a notation it cannot read is left to the page");
  // The threshold is where black and white text contrast equally: mid grey #777 is just above it, #757575 just below.
  assert.equal(themeScheme({ background: "#777777" }), "light");
  assert.equal(themeScheme({ background: "#757575" }), "dark");
});

test("a dark host palette without a scheme sets color-scheme dark, so light-dark() tokens pick their dark side", () => {
  const css = themeToCss({ background: "#1a1a1a", foreground: "#ededed" });
  assert.match(css, /color-scheme:dark/);
  const doc = buildSrcDoc('<div class="nx-card">hi</div>', { theme: { background: "#1a1a1a", foreground: "#ededed" } });
  assert.match(doc, /<meta name="color-scheme" content="dark" \/>/);
});
