// Renderer page for json-render (official shadcn catalog). Exposes window.renderSpec(spec).
import React from "react";
import { createRoot } from "react-dom/client";
import { defineCatalog } from "@json-render/core";
import { defineRegistry, Renderer, JSONUIProvider, schema } from "@json-render/react";
import { shadcnComponents, shadcnComponentDefinitions } from "@json-render/shadcn";
const catalog = defineCatalog(schema, { components: shadcnComponentDefinitions, actions: {} });
const { registry } = defineRegistry(catalog, { components: shadcnComponents });
window.renderSpec = (spec) => {
  createRoot(document.getElementById("root")).render(<JSONUIProvider registry={registry} initialState={(spec && spec.state) || {}}><Renderer spec={spec} registry={registry} /></JSONUIProvider>);
};
