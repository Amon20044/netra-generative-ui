"use client";

import { useEffect } from "react";

/**
 * Wires the full Lucide set (2,000+ icons) into the renderer, so every generated visual can use any icon by name instead of drawing
 * its own SVG. Loaded after the page is idle (it is ~120 KB gzipped); until then the built-in core set (~280 icons) answers, and any
 * near miss is corrected to the closest icon.
 */
export function IconsBoot() {
  useEffect(() => {
    let cancelled = false;
    const load = () => { void import("netra-engine/icons").then((m) => { if (!cancelled) m.registerLucideAll(); }).catch(() => { /* the core set stays */ }); };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(load, { timeout: 2500 }); else setTimeout(load, 1200);
    return () => { cancelled = true; };
  }, []);
  return null;
}
