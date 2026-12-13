// Offline: minified + gzip client bundle sizes and installed package size. Reads only. Writes results/offline-packages.json.
//   node benchmarks/headtohead/scripts/bundle-size.mjs
// Two bundle numbers per entry: React bundled in, and React/react-dom external (renderer code alone).
// "minimal" entries import only the renderer APIs named in sandbox/entries/*.mjs. "whole" entries re-export the whole
// package (no minimal renderer was identified), so they overstate the minimal renderer and are labelled that way.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { HERE, SANDBOX, RESULTS, REPO } from "./common.mjs";

const req = createRequire(join(REPO, "package.json"));
const esbuild = req("esbuild");
const ENTRIES = join(SANDBOX, "entries");

const ENTRY_TABLE = [
  { name: "@json-render/react", entry: "jsonrender.mjs", kind: "minimal", pkg: "@json-render/react" },
  { name: "@openuidev/react-lang", entry: "openui.mjs", kind: "minimal", pkg: "@openuidev/react-lang" },
  { name: "netra-artifacts (flow runtime)", entry: "netra-flow.mjs", kind: "minimal", pkg: null, repoPkg: "packages/netra-engine" },
  { name: "@a2ui/react", entry: "whole-a2ui-react.mjs", kind: "whole", pkg: "@a2ui/react" },
  { name: "@copilotkit/a2ui-renderer", entry: "whole-copilotkit-a2ui.mjs", kind: "whole", pkg: "@copilotkit/a2ui-renderer" },
  { name: "@hashbrownai/react", entry: "whole-hashbrown-react.mjs", kind: "whole", pkg: "@hashbrownai/react" },
  { name: "@tambo-ai/react", entry: "whole-tambo-react.mjs", kind: "whole", pkg: "@tambo-ai/react" },
  { name: "@mcp-ui/client", entry: "whole-mcp-ui-client.mjs", kind: "whole", pkg: "@mcp-ui/client" },
  { name: "@modelcontextprotocol/ext-apps/react", entry: "whole-ext-apps-react.mjs", kind: "whole", pkg: "@modelcontextprotocol/ext-apps" },
  { name: "@ag-ui/core", entry: "whole-ag-ui-core.mjs", kind: "protocol (no renderer)", pkg: "@ag-ui/core" },
];

async function bundle(entryFile, external) {
  const r = await esbuild.build({
    entryPoints: [join(ENTRIES, entryFile)], bundle: true, minify: true, format: "esm", platform: "browser",
    write: false, external, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent", treeShaking: true,
  });
  const code = Buffer.from(r.outputFiles[0].contents);
  return { minBytes: code.length, gzipBytes: gzipSync(code, { level: 9 }).length };
}

function dirBytes(dir) {
  try { return Number(execFileSync("du", ["-sk", dir]).toString().split("\t")[0]) * 1024; } catch { return null; }
}

function pkgVersion(name) {
  try { return JSON.parse(readFileSync(join(SANDBOX, "node_modules", name, "package.json"), "utf8")).version; } catch { return null; }
}

const out = [];
for (const t of ENTRY_TABLE) {
  const withReact = await bundle(t.entry, []);
  const noReact = await bundle(t.entry, ["react", "react-dom", "react/jsx-runtime", "react-dom/client"]);
  let version = null, license = null, installedBytes = null;
  if (t.pkg) {
    version = pkgVersion(t.pkg);
    try { license = JSON.parse(readFileSync(join(SANDBOX, "node_modules", t.pkg, "package.json"), "utf8")).license ?? null; } catch {}
    installedBytes = dirBytes(join(SANDBOX, "node_modules", t.pkg));
  } else {
    version = JSON.parse(readFileSync(join(REPO, t.repoPkg, "package.json"), "utf8")).version;
    license = JSON.parse(readFileSync(join(REPO, t.repoPkg, "package.json"), "utf8")).license ?? "see repo";
    installedBytes = dirBytes(join(REPO, "packages/netra-engine/dist"));
  }
  out.push({
    name: t.name, version, license, bundleKind: t.kind,
    installedBytes, installedBytesNote: t.repoPkg ? "dist/ folder of the repo package (not an npm install)" : "own package folder under sandbox/node_modules (excludes dependencies not in that folder)",
    minifiedBytes: withReact.minBytes, gzipBytes: withReact.gzipBytes, gzipBytesReactExternal: noReact.gzipBytes,
    entry: t.entry,
  });
}
mkdirSync(RESULTS, { recursive: true });
writeFileSync(join(RESULTS, "offline-packages.json"), JSON.stringify({ generatedAt: new Date().toISOString(), rows: out }, null, 2) + "\n");
for (const r of out) console.log(`${r.name} ${r.version} | ${r.bundleKind} | gzip ${r.gzipBytes} B (react external ${r.gzipBytesReactExternal} B) | installed ${r.installedBytes} B`);
