import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NetraUi } from "../dist/uikit/react.js";
import {
  UI_COMPONENTS,
  UI_EXAMPLES,
  UI_SIGNATURE_SET,
  checkUiTuples,
  normalizeUi,
  renderUi,
  searchUiCatalog,
} from "../dist/uikit/index.js";

test("top to bottom diagrams and semantic icons regardless of incoming direction", () => {
  for (const direction of ["LR", "horizontal", "BT", "right", "left", "down"]) {
    const spec = {
      type: "Flowchart",
      direction,
      dir: direction,
      nodes: [
        { id: "a", title: "Lungs" },
        { id: "b", title: "Delivery" },
        { id: "c", title: "Pending" },
      ],
      edges: ["a>b", "b>c"],
    };
    const tree = normalizeUi(spec);
    assert.equal(tree.dir, "down");
    assert.equal(tree.direction, undefined);
    const html = renderUi(tree);
    assert.match(html, /data-dir="down"/);
    assert.match(html, /data-tone="warn"/);
    assert.equal(html.match(/nxk-fnode-ico/g).length, 3);
  }
  assert.equal(searchUiCatalog("flow chart", 1, "core")[0].name, "Flowchart");
  assert.equal(searchUiCatalog("iframe", 1)[0].name, "Html");
  for (const c of UI_COMPONENTS) {
    assert.ok(UI_EXAMPLES[c.name], c.name);
    assert.deepEqual(checkUiTuples(UI_EXAMPLES[c.name], UI_SIGNATURE_SET).issues, [], c.name);
  }
});

test("nested custom React receives parsed props, trusted handlers and ordered named slots inside a sheet in a tab", () => {
  const parcel = {
    type: "Parcel",
    code: "B12",
    internal: "secret",
    bindings: "untrusted",
    children: [
      { type: "Text", text: "Order details" },
      { type: "Badge", text: "Confirmed", slot: "footer" },
      { type: "Button", label: "Track", slot: "footer" },
    ],
  };
  let calls = 0;
  const components = {
    Parcel: (props) => {
      calls++;
      assert.equal(props.code, "b12");
      assert.equal(props.internal, undefined);
      assert.equal(props.bindings, undefined);
      assert.equal(typeof props.onAsk, "function");
      return h("div", {}, props.children, h("footer", {}, props.slots.footer));
    },
  };
  const opts = {
    components,
    parseProps: {
      Parcel: ({ code }) => {
        if (!code) throw Error();
        return { code: code.toLowerCase() };
      },
    },
    spec: {
      type: "Tabs",
      tabs: [
        {
          label: "Overview",
          children: [{ type: "Sheet", title: "Details", label: "Open", children: [parcel, { ...parcel, code: null }] }],
        },
      ],
    },
  };
  const html = renderToStaticMarkup(h(NetraUi, opts));
  assert.equal(calls, 1);
  assert.match(html, /data-kind="sheet"/);
  assert.match(html, /Order details.*<footer>.*Confirmed.*Track.*<\/footer>/s);
  assert.match(html, /aria-controls/);
});
