// Renderer page for OpenUI Lang (official default genui-lib). Exposes window.renderOpenUI(text).
import React from "react";
import { createRoot } from "react-dom/client";
import { Renderer } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import "@openuidev/react-ui/index.css";
window.renderOpenUI = (text) => {
  createRoot(document.getElementById("root")).render(<Renderer response={text} library={openuiLibrary} isStreaming={false} />);
};
