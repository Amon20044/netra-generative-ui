"use client";

import * as React from "react";
import { useArtifactStyles } from "./styles.js";
import { StreamingHtmlProjector } from "../stream/assembleDocument.js";
import { DEFAULT_PREVIEW_OPTIONS } from "../constants/defaults.js";
import { mergeConfig } from "../utils/mergeConfig.js";
import type { HtmlArtifactPreviewOptions } from "../types/client.js";
import { buildSrcDoc, resolveSandbox } from "./iframeSrcDoc.js";
import { useIframeAutoSize } from "./iframeSizing.js";
import type { ArtifactTheme } from "../types/artifact.js";
import type { ArtifactAction } from "../types/client.js";
import { postMotion, useMotionSettings } from "../client/motion.js";

export interface HtmlArtifactPreviewProps {
  html: string;
  streaming?: boolean;
  errored?: boolean;
  title?: string;
  options?: HtmlArtifactPreviewOptions;
  /** Host theme injected into the iframe so the artifact matches the site. */
  theme?: ArtifactTheme;
  /** Chromeless: transparent wrapper, no surface/skeleton box — for seamless mode. */
  bare?: boolean;
  /**
   * Bump this number to force a clean reload of the iframe — re-running scripts
   * and games from scratch. The initial value is ignored; only changes re-run.
   */
  reloadSignal?: number;
  /** Steps of a live 3D build, forwarded to the frame as they arrive (the whole list is re-sent on load, so a remount replays it). */
  liveOps?: unknown[];
  /** Interactions reported by the iframe (`ask`, `emit`, ...). Verified to come from this frame. */
  onAction?: (action: Omit<ArtifactAction, "artifactId">) => void;
}

export function HtmlArtifactPreview(props: HtmlArtifactPreviewProps) {
  useArtifactStyles();
  const { html, streaming = false, errored = false, title, options, theme, bare = false, reloadSignal, liveOps, onAction } = props;
  const onActionRef = React.useRef(onAction);
  React.useEffect(() => {
    onActionRef.current = onAction;
  }, [onAction]);

  const opts = React.useMemo(
    () => mergeConfig(DEFAULT_PREVIEW_OPTIONS, options),
    [options]
  );

  // Detect host color-scheme when bare seamless mode has no explicit theme.colorScheme, so outer iframe and embedded document always match (prevents opaque white canvas in dark mode).
  const [hostScheme, setHostScheme] = React.useState<"light" | "dark" | undefined>(undefined);
  React.useEffect(() => {
    if (!bare || theme?.colorScheme || typeof document === "undefined") return;
    const detect = () => {
      const root = document.documentElement;
      const cs = getComputedStyle(root).colorScheme;
      if (root.classList.contains("dark") || root.dataset.theme === "dark" || cs === "dark") setHostScheme("dark");
      else if (root.classList.contains("light") || root.dataset.theme === "light" || cs === "light") setHostScheme("light");
    };
    detect();
    const mo = new MutationObserver(detect);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
    return () => mo.disconnect();
  }, [bare, theme?.colorScheme]);

  const effectiveTheme = React.useMemo<ArtifactTheme | undefined>(() => {
    if (!theme && !hostScheme) return undefined;
    if (theme?.colorScheme || !hostScheme) return theme;
    return { ...theme, colorScheme: hostScheme };
  }, [theme, hostScheme]);

  const effectiveScheme = effectiveTheme?.colorScheme === "dark" ? "dark" : effectiveTheme?.colorScheme === "light" ? "light" : undefined;

  const { ref: iframeRef, height, onLoad, measure } = useIframeAutoSize({
    enabled: opts.autoResize,
    minHeight: opts.minHeight,
    maxHeight: opts.maxHeight,
  });

  const [srcDoc, setSrcDoc] = React.useState<string>("");
  // Bumped by `rerun()` and used as the iframe `key`, so a re-run remounts the
  // frame and executes scripts/games again from a clean slate.
  const [runNonce, setRunNonce] = React.useState(0);

  // Tracks the last document we rendered and whether the iframe has loaded once.
  // Lets us update the *live* document in place while streaming instead of
  // reassigning `srcDoc` (which fully reloads the frame and flashes blank).
  const lastDocRef = React.useRef<string>("");
  const loadedRef = React.useRef(false);
  // True once a real (non-empty) document has loaded and painted. Until then the frame is hidden behind a themed
  // skeleton: an iframe with no document yet paints an opaque WHITE backdrop in a dark page (color-scheme mismatch).
  const [ready, setReady] = React.useState(false);
  // Load gating while streaming: a sandboxed frame can't be patched in place, so each repaint is a navigation. Never
  // start the next one before the last has loaded (a burst of navigations never paints and flickers), and space them out.
  const pendingLoadRef = React.useRef(false);
  const queuedDocRef = React.useRef<string | null>(null);
  const lastCommitRef = React.useRef(0);
  const cleanupNavigationRef = React.useRef<(() => void) | null>(null);

  // One persistent parser for the whole stream: each frame feeds only the new
  // tail (O(n) total) instead of re-parsing the full accumulated HTML (O(n²)).
  const projectorRef = React.useRef<StreamingHtmlProjector | null>(null);

  // Latest inputs, read by the throttled flush without re-subscribing it.
  const stateRef = React.useRef({ html, streaming, opts });
  React.useLayoutEffect(() => {
    stateRef.current = { html, streaming, opts };
  }, [html, streaming, opts]);

  // Throttle bookkeeping: coalesce bursts of tokens into frame-aligned paints.
  const schedRef = React.useRef<{
    raf: number | null;
    timer: ReturnType<typeof setTimeout> | null;
    last: number;
  }>({ raf: null, timer: null, last: 0 });

  const motion = useMotionSettings();
  // Whatever moves in this frame follows the page's speed setting: on every load and whenever the slider moves.
  React.useEffect(() => {
    postMotion(iframeRef.current, motion);
  }, [motion, iframeRef]);

  const liveRef = React.useRef<unknown[] | undefined>(liveOps);
  const postLive = React.useCallback(() => {
    const ops = liveRef.current;
    if (!ops || !ops.length) return;
    try {
      iframeRef.current?.contentWindow?.postMessage({ nxScene: { ops } }, "*");
    } catch {
      /* frame gone */
    }
  }, [iframeRef]);
  React.useEffect(() => {
    liveRef.current = liveOps;
    if (loadedRef.current) postLive();
  }, [liveOps, postLive]);

  const commitTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Paint the newest queued document once the frame is free and the spacing has passed.
  const drainQueued = React.useCallback(() => {
    if (queuedDocRef.current == null || commitTimerRef.current != null || pendingLoadRef.current) return;
    const wait = Math.max(0, STREAM_REPAINT_MS - (now() - lastCommitRef.current));
    commitTimerRef.current = setTimeout(() => {
      commitTimerRef.current = null;
      const next = queuedDocRef.current;
      queuedDocRef.current = null;
      if (next != null) {
        pendingLoadRef.current = true;
        lastCommitRef.current = now();
        setSrcDoc(next);
      }
    }, wait);
  }, []);
  const handleLoad = React.useCallback(() => {
    pendingLoadRef.current = false;
    if (iframeRef.current?.getAttribute("srcdoc")) setReady(true);
    drainQueued();
    postMotion(iframeRef.current);
    // a fixed-size frame (the expanded view): a lone 3D scene grows to fill it
    if (!stateRef.current.opts.autoResize) { try { iframeRef.current?.contentWindow?.postMessage({ nxFill: true }, "*"); } catch { /* gone */ } }
    postLive();
    loadedRef.current = true;
    onLoad();
    cleanupNavigationRef.current?.();
    cleanupNavigationRef.current = attachIframeHashNavigation(iframeRef.current);
  }, [iframeRef, onLoad, postLive, drainQueued]);

  // Commit a built document to the frame: patch the live DOM in place once the
  // frame has loaded (no reload, no flash), else seed it via `srcDoc`.
  const paint = React.useCallback(
    (doc: string, forceReload = false) => {
      // The same document is never painted again, forced or not: re-setting an identical srcdoc does not reload the frame, so a
      // "forced reload" of it would leave `loaded` false forever (and drop live 3D steps and motion settings sent to it).
      if (doc === lastDocRef.current) return;
      lastDocRef.current = doc;
      const iframe = iframeRef.current;
      if (forceReload) {
        loadedRef.current = false;
        cleanupNavigationRef.current?.();
        cleanupNavigationRef.current = null;
        queuedDocRef.current = null;
        pendingLoadRef.current = true;
        lastCommitRef.current = now();
        setSrcDoc(doc);
        return;
      }
      if (loadedRef.current && iframe) {
        try {
          const target = iframe.contentDocument;
          if (!target) throw new Error("iframe document unavailable");
          patchIframeDocument(target, doc);
          measure();
          return;
        } catch {
          // Fall back to a full reload if in-place patching isn't possible.
        }
      }
      // A navigation is still loading, or the last one was moments ago: keep only the newest document and paint it once the frame
      // has landed and the spacing has passed.
      const since = now() - lastCommitRef.current;
      if ((pendingLoadRef.current && since < 2000) || commitTimerRef.current != null || since < STREAM_REPAINT_MS) {
        queuedDocRef.current = doc;
        if (!pendingLoadRef.current || since >= 2000) {
          pendingLoadRef.current = false;
          drainQueued();
        }
        return;
      }
      pendingLoadRef.current = true;
      lastCommitRef.current = now();
      setSrcDoc(doc);
    },
    [iframeRef, measure, drainQueued],
  );

  // Build + paint from the newest inputs. Cheap parse work runs every call so
  // the projector stays in sync; the expensive sanitize+DOM write is gated by
  // the scheduler. Skipped frames are safe — the projector catches up the tail.
  const flush = React.useCallback(() => {
    schedRef.current.last = now();
    const { html, streaming, opts } = stateRef.current;
    if (!html) return;

    let finalHtml = html;
    if (streaming) {
      const projector =
        projectorRef.current ?? (projectorRef.current = new StreamingHtmlProjector());
      const assembled = projector.update(html);
      if (!assembled.renderable) return;
      finalHtml = assembled.html;
    }

    const doc = buildSrcDoc(finalHtml, {
      sanitize: opts.sanitize,
      seamless: true,
      resizeBridge: opts.allowScripts || opts.allowVideoEmbeds || opts.allowModuleImports,
      camouflage: bare,
      theme: effectiveTheme,
      sanitizeOptions: opts,
    });
    paint(doc, !streaming && (opts.allowScripts || opts.allowModuleImports));
  }, [paint, effectiveTheme, bare]);

  // Force a clean reload of the current document: rebuild it and remount the
  // iframe (via runNonce) so scripts and games execute again from zero. Used by
  // the toolbar/seamless "Re-run" button.
  const rerun = React.useCallback(() => {
    const { html, opts } = stateRef.current;
    if (!html) return;
    const doc = buildSrcDoc(html, {
      sanitize: opts.sanitize,
      seamless: true,
      resizeBridge:
        opts.allowScripts || opts.allowVideoEmbeds || opts.allowModuleImports,
      camouflage: bare,
      theme: effectiveTheme,
      sanitizeOptions: opts,
    });
    loadedRef.current = false;
    lastDocRef.current = doc;
    cleanupNavigationRef.current?.();
    cleanupNavigationRef.current = null;
    queuedDocRef.current = null;
    pendingLoadRef.current = true;
    lastCommitRef.current = now();
    setSrcDoc(doc);
    setRunNonce((n) => n + 1);
  }, [effectiveTheme, bare]);

  // External re-run trigger: only fire when the signal actually changes.
  const prevReloadRef = React.useRef(reloadSignal);
  React.useEffect(() => {
    if (prevReloadRef.current === reloadSignal) return;
    prevReloadRef.current = reloadSignal;
    rerun();
  }, [reloadSignal, rerun]);

  // Auto-refresh EVERY time the artifact enters the viewport — including the
  // first appearance and when an older chat is opened — so every iframe re-runs
  // its scripts/games and re-measures height (recovers any collapsed/stale
  // frame). Only the false→true transition fires, and never while streaming.
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let wasVisible = false;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((e) => e.isIntersecting);
        if (visible && !wasVisible && !stateRef.current.streaming) {
          rerun();
        }
        wasVisible = visible;
      },
      { threshold: 0.01 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rerun]);

  // Schedule a flush, throttled to at most once per `debounceMs` and aligned to
  // an animation frame so rapid SSE deltas don't trigger a render storm.
  const schedule = React.useCallback(() => {
    const sched = schedRef.current;
    if (sched.raf != null || sched.timer != null) return; // already pending
    const interval = stateRef.current.opts.debounceMs ?? 0;
    const wait = Math.max(0, interval - (now() - sched.last));
    const fire = () => {
      sched.timer = null;
      if (typeof requestAnimationFrame !== "undefined") {
        sched.raf = requestAnimationFrame(() => {
          sched.raf = null;
          flush();
        });
      } else {
        flush();
      }
    };
    if (wait <= 0) fire();
    else sched.timer = setTimeout(fire, wait);
  }, [flush]);

  React.useEffect(() => {
    if (!html) {
      lastDocRef.current = "";
      loadedRef.current = false;
      queuedDocRef.current = null;
      pendingLoadRef.current = false;
      setReady(false);
      projectorRef.current?.reset();
      cleanupNavigationRef.current?.();
      cleanupNavigationRef.current = null;
      cancelScheduled(schedRef.current);
      return;
    }
    if (!streaming) {
      // Authoritative final document: paint immediately, skip the throttle.
      cancelScheduled(schedRef.current);
      flush();
      // The final <style> block streams LAST (the hybrid model puts the shared
      // design system at the end of <body>), and fonts/images settle a beat
      // after the last token — all of which change the laid-out height. Re-run
      // the measurement across a few frames so the iframe locks to the FINAL
      // styled height instead of a mid-stream (unstyled) estimate.
      const raf =
        typeof requestAnimationFrame !== "undefined"
          ? requestAnimationFrame(measure)
          : null;
      const timers = [120, 360, 800].map((ms) => setTimeout(measure, ms));
      return () => {
        if (raf != null && typeof cancelAnimationFrame !== "undefined") {
          cancelAnimationFrame(raf);
        }
        timers.forEach(clearTimeout);
      };
    }
    schedule();
  }, [html, streaming, opts, flush, schedule, measure]);

  // Interactions from the iframe: only messages from THIS frame, only a small known shape.
  React.useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { type?: unknown; action?: unknown; payload?: unknown } | null;
      if (!data || data.type !== "netra-artifact:action" || typeof data.action !== "string") return;
      const payload =
        data.payload && typeof data.payload === "object" ? (data.payload as Record<string, unknown>) : {};
      try {
        onActionRef.current?.({ action: data.action.slice(0, 64), payload });
      } catch {
        // A host handler must never break the preview.
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [iframeRef]);

  // Cancel any pending paint on unmount.
  React.useEffect(
    () => () => {
      cleanupNavigationRef.current?.();
      cancelScheduled(schedRef.current);
      if (commitTimerRef.current != null) clearTimeout(commitTimerRef.current);
    },
    [],
  );

  const sandbox = React.useMemo(
    () => resolveSandbox({ ...opts, sandbox: options?.sandbox }),
    [opts, options?.sandbox],
  );

  // In bare/seamless mode the host surface shows through: no background, no
  // skeleton box, no progress bar — just the transparent artifact inline.
  const iframeSrcDoc = html ? srcDoc : "";
  const showSkeleton = !html && !errored && !bare;
  // Seamless frames: a flat, theme-following placeholder until the first real document has painted.
  const showBareSkeleton = bare && !errored && (!iframeSrcDoc || !ready);
  const minHeight = bare ? 0 : opts.minHeight;

  return (
    <div
      ref={containerRef}
      style={{
        position: "relative",
        width: "100%",
        background: bare ? "transparent" : "var(--aha-bg)",
        minHeight,
        maxHeight: opts.autoResize ? undefined : opts.maxHeight,
        overflow: opts.autoResize ? "hidden" : "auto",
        transition: "height 0.15s ease-out",
        // Auto-resize: track the measured content height. Fixed mode (e.g. the
        // fullscreen modal): fill the parent so the artifact uses the whole
        // screen instead of collapsing to minHeight.
        height: opts.autoResize ? height : "100%",
      }}
    >
      {streaming && !bare && <div className="aha-progress" aria-hidden />}

      <iframe
        key={runNonce}
        ref={iframeRef}
        srcDoc={iframeSrcDoc}
        title={title || "Artifact preview"}
        sandbox={sandbox}
        onLoad={handleLoad}
        scrolling={opts.autoResize ? "no" : "auto"}
        style={{
          display: "block",
          width: "100%",
          height: opts.autoResize ? height : "100%",
          minHeight,
          border: "none",
          background: "transparent",
          // Match the embedded document's color-scheme so the browser keeps the
          // iframe backdrop transparent instead of compositing an opaque white/dark sheet.
          colorScheme: effectiveScheme,
          pointerEvents: streaming && !iframeSrcDoc ? "none" : "auto",
          opacity: showSkeleton || showBareSkeleton ? 0 : 1,
          transition: "opacity 0.2s ease",
        }}
      />

      {showSkeleton && (
        <div className="aha-skel" style={{ minHeight: opts.minHeight }}>
          <div className="row" />
          <div className="row" />
          <div className="row" />
          <div className="row" />
          <div className="row" />
          <div className="row" />
        </div>
      )}

      {showBareSkeleton && (
        <div className="aha-skel-bare" role="status" aria-label="Building the visual">
          <div className="b t" />
          <div className="b s" />
          <div className="b chart" />
          <div className="tiles">
            <div className="b" />
            <div className="b" />
            <div className="b" />
          </div>
        </div>
      )}

      {errored && (
        <div
          className="aha-overlay"
          style={{
            position: html ? "absolute" : "relative",
            inset: html ? 0 : undefined,
            minHeight: html ? undefined : opts.minHeight,
          }}
        >
          <div>
            <div style={{ fontWeight: 600, color: "var(--aha-fg)", marginBottom: 4 }}>
              Preview unavailable
            </div>
            {html ? "Showing the last valid snapshot." : "The artifact could not be rendered."}
          </div>
        </div>
      )}
    </div>
  );
}

/** Minimum spacing between streamed repaints of a sandboxed frame (each one is a reload). */
const STREAM_REPAINT_MS = 320;

/** Monotonic-ish clock; falls back to Date.now where performance is absent. */
function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

/** Cancel any pending rAF/timeout held in the scheduler record. */
function cancelScheduled(sched: {
  raf: number | null;
  timer: ReturnType<typeof setTimeout> | null;
}): void {
  if (sched.raf != null && typeof cancelAnimationFrame !== "undefined") {
    cancelAnimationFrame(sched.raf);
  }
  if (sched.timer != null) clearTimeout(sched.timer);
  sched.raf = null;
  sched.timer = null;
}

function attachIframeHashNavigation(
  iframe: HTMLIFrameElement | null,
): () => void {
  let doc: Document | null | undefined;
  try {
    doc = iframe?.contentDocument;
  } catch {
    return () => {};
  }
  if (!iframe || !doc) return () => {};

  const onClick = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    const target = event.target instanceof Element ? event.target : null;
    const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
    const hash = anchor ? getSameDocumentHash(anchor, doc) : null;
    if (!hash) return;

    const destination = findHashDestination(doc, hash);
    if (!destination) return;

    event.preventDefault();
    const iframeTop = iframe.getBoundingClientRect().top;
    const destinationTop =
      destination === doc.documentElement
        ? 0
        : destination.getBoundingClientRect().top;
    const y = window.scrollY + iframeTop + destinationTop - 12;
    window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
  };

  doc.addEventListener("click", onClick);
  return () => doc.removeEventListener("click", onClick);
}

function getSameDocumentHash(anchor: HTMLAnchorElement, doc: Document): string | null {
  const raw = anchor.getAttribute("href");
  if (!raw) return null;
  if (raw.startsWith("#")) return raw;

  try {
    const target = new URL(anchor.href);
    const current = new URL(doc.location.href);
    if (
      target.hash &&
      target.origin === current.origin &&
      target.pathname === current.pathname &&
      target.search === current.search
    ) {
      return target.hash;
    }
  } catch {
    return null;
  }
  return null;
}

function findHashDestination(doc: Document, hash: string): Element | null {
  if (hash === "#") return doc.documentElement;
  const id = safeDecodeURIComponent(hash.slice(1));
  if (!id) return doc.documentElement;
  return doc.getElementById(id) ?? doc.getElementsByName(id)[0] ?? null;
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Apply an already-built, sanitized full document into a live same-origin iframe
 * without reloading it. We replace the `<head>` styles and `<body>` contents in
 * place; the `<body>` node itself persists, so the auto-size ResizeObserver keeps
 * firing and the frame never flashes blank. Parsing happens in the parent via
 * `DOMParser`, which never executes scripts.
 */
function patchIframeDocument(target: Document, fullDoc: string): void {
  if (typeof DOMParser === "undefined" || !target.body) {
    throw new Error("in-place patch unavailable");
  }
  const parsed = new DOMParser().parseFromString(fullDoc, "text/html");
  if (!parsed.body) throw new Error("no body in parsed document");

  if (target.head && parsed.head && target.head.innerHTML !== parsed.head.innerHTML) {
    target.head.innerHTML = parsed.head.innerHTML;
  }
  // Mirror root/body attributes. Camouflage puts transparent background and CSS
  // variables on <html style="...">, so missing this makes the live preview
  // diverge from PDF/static renders.
  mirrorAttributes(target.documentElement, parsed.documentElement);
  mirrorAttributes(target.body, parsed.body);
  if (target.body.innerHTML !== parsed.body.innerHTML) {
    target.body.innerHTML = parsed.body.innerHTML;
  }
}

function mirrorAttributes(target: Element, source: Element): void {
  const sourceNames = new Set<string>();
  for (const attr of Array.from(source.attributes)) {
    sourceNames.add(attr.name);
    if (target.getAttribute(attr.name) !== attr.value) {
      target.setAttribute(attr.name, attr.value);
    }
  }
  for (const attr of Array.from(target.attributes)) {
    if (!sourceNames.has(attr.name)) {
      target.removeAttribute(attr.name);
    }
  }
}
