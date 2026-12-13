// Bundles the two React renderer pages (json-render shadcn, OpenUI default library) for the Chrome harness.
// Reads the sandbox packages; writes only under bundles/. Also writes a Tailwind CSS file for the shadcn classes
// (generated with the installed tailwindcss compile API from class-like tokens found in @json-render/shadcn's dist).
//   node benchmarks/headtohead/scripts/build-render-bundles.mjs
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { HERE, ROOT, SANDBOX, REPO } from "./common.mjs";

const req = createRequire(join(REPO, "package.json"));
const esbuild = req("esbuild");
const out = join(ROOT, "bundles");
mkdirSync(out, { recursive: true });

for (const [entry, name] of [["render-jr.jsx", "render-jr"], ["render-openui.jsx", "render-openui"]]) {
  await esbuild.build({
    entryPoints: [join(SANDBOX, "entries", entry)], bundle: true, minify: false, format: "iife", platform: "browser",
    outfile: join(out, `${name}.js`), define: { "process.env.NODE_ENV": '"production"' }, jsx: "automatic",
    loader: { ".css": "css" }, logLevel: "warning",
  });
}

// Tailwind for shadcn classes: candidates are tokens found in the shadcn dist source.
const sreq = createRequire(join(SANDBOX, "package.json"));
const { compile } = await import(sreq.resolve("@tailwindcss/node"));
const shadcnDist = join(SANDBOX, "node_modules/@json-render/shadcn/dist");
const tokens = new Set();
for (const f of readdirSync(shadcnDist).filter((x) => /\.(js|mjs)$/.test(x))) {
  for (const m of readFileSync(join(shadcnDist, f), "utf8").matchAll(/[\w:\-\[\]\/\.%!()]+/g)) tokens.add(m[0]);
}
const compiler = await compile('@import "tailwindcss/utilities";', { base: SANDBOX, onDependency() {} });
const css = compiler.build([...tokens]);
writeFileSync(join(out, "render-jr.css"), css);
console.log("bundles written:", readdirSync(out).join(", "), "| tailwind candidates:", tokens.size);
