import { UIKIT_CSS } from "./css.js";
import { UIKIT_RUNTIME } from "./runtime.js";
import { renderUi } from "./render.js";
import { themeVars } from "./theme.js";
import type { ArtifactTheme } from "../types/artifact.js";

/** What a component asks the host to do: `ask` (send a follow-up), `emit` (your own event), `diagram-change` (an edited flowchart). */
export interface UiAction { action: string; payload: Record<string, unknown> & { text?: string } }

/** Add the kit's styles and runtime to a document once. Pass your CSP nonce if the page uses one. Safe to call any number of times. */
export function ensureUiKit(doc: Document = document, options: { nonce?: string } = {}): void {
  if (!doc?.head) return;
  if (!doc.querySelector("style[data-nxk-css]")) {
    const s = doc.createElement("style");
    s.setAttribute("data-nxk-css", "");
    if (options.nonce) s.nonce = options.nonce;
    s.textContent = UIKIT_CSS;
    doc.head.appendChild(s);
  }
  const w = doc.defaultView as (Window & { NXK?: unknown }) | null;
  if (w && !w.NXK && !doc.querySelector("script[data-nxk-runtime]")) {
    const sc = doc.createElement("script");
    sc.setAttribute("data-nxk-runtime", "");
    if (options.nonce) sc.nonce = options.nonce;
    sc.textContent = UIKIT_RUNTIME;
    doc.head.appendChild(sc);
  }
}

import { connectUiFrames, type UiBindings } from "./bindings.js";

export interface MountUiOptions {
  bindings?: UiBindings;
  /** Your theme; leave it out to follow the page's own colors and color scheme. */
  theme?: ArtifactTheme;
  /** Every action a component raises. */
  onAction?: (action: UiAction) => void;
  /** Shortcut for `ask` actions: the follow-up text a button or form wants to send. */
  onAsk?: (text: string) => void;
  nonce?: string;
}

/**
 * Render a UI spec into an element of your page, with no framework. Returns `update(spec)` and `destroy()`.
 *
 *   const ui = mountUi(document.getElementById("answer"), spec, { onAsk: (text) => chat.send(text) });
 */
export function mountUi(target: HTMLElement, spec: unknown, options: MountUiOptions = {}): { update(spec: unknown): void; destroy(): void } {
  const doc = target.ownerDocument;
  ensureUiKit(doc, { nonce: options.nonce });
  const vars = options.theme ? themeVars(options.theme) : undefined;
  for (const [k, v] of Object.entries(vars ?? {})) target.style.setProperty(k, v);
  const listen = (e: Event) => {
    const d = (e as CustomEvent<UiAction>).detail;
    if (!d) return;
    options.onAction?.(d);
    if (d.action === "ask" && typeof d.payload?.text === "string") options.onAsk?.(d.payload.text);
  };
  target.addEventListener("nxk-action", listen);
  let disconnect: () => void = () => {};
  const paint = (next: unknown) => {
    disconnect();
    disconnect = connectUiFrames(target, options.bindings);
    target.innerHTML = renderUi(next, { mode: "inline", vars });
    (doc.defaultView as (Window & { NXK?: { init(root?: ParentNode): void } }) | null)?.NXK?.init(target);
  };
  paint(spec);
  return {
    update: paint,
    destroy() { disconnect(); target.removeEventListener("nxk-action", listen); target.innerHTML = ""; },
  };
}
