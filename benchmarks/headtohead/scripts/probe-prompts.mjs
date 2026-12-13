// Probe only: prints the size and head of each framework's official prompt. No network, no key.
import { createRequire } from "node:module";
const req = createRequire(new URL("../sandbox/package.json", import.meta.url));
const core = await import(req.resolve("@json-render/core"));
const react = await import(req.resolve("@json-render/react"));
const shadcn = await import(req.resolve("@json-render/shadcn"));
const catalog = core.defineCatalog(react.schema, { components: shadcn.shadcnComponentDefinitions, actions: {} });
const jr = catalog.prompt();
console.log("jsonrender chars", jr.length, "\n", jr.slice(0, 1500));
const oui = await import(req.resolve("@openuidev/react-ui/genui-lib"));
const op = oui.openuiLibrary.prompt(oui.openuiPromptOptions);
console.log("openui chars", op.length, "\n", op.slice(0, 1200));
