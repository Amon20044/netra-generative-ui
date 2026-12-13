"use client";

import * as React from "react";
import { HtmlArtifactToolbar } from "./HtmlArtifactToolbar.js";
import { HtmlArtifactPreview } from "./HtmlArtifactPreview.js";
import { HtmlArtifactCodeView } from "./HtmlArtifactCodeView.js";
import { HtmlArtifactModal } from "./HtmlArtifactModal.js";
import { buildSrcDoc } from "./iframeSrcDoc.js";
import { useArtifactStyles } from "./styles.js";
import type {
  ArtifactTab,
  CardRadius,
  HtmlArtifactCardProps,
} from "../types/client.js";

const RADIUS: Record<CardRadius, number> = { md: 14, xl: 18, "2xl": 22, "3xl": 28 };

/**
 * The seamless artifact card: a refined header (window dots, segmented
 * preview/code tabs, pill copy/download/fullscreen actions), a sandboxed iframe
 * preview that streams in layer-by-layer, and a premium ring + layered-shadow
 * frame. No flat white box, no host-CSS dependency.
 */
export function HtmlArtifactCard(props: HtmlArtifactCardProps) {
  useArtifactStyles();
  const {
    artifact,
    variant = "elevated",
    radius = "2xl",
    showToolbar = true,
    defaultTab = "preview",
    allowFullscreen = true,
    allowCopy = true,
    allowDownload = true,
    allowPdf = true,
    presentation = "card",
    theme,
    previewOptions,
    className,
    onAction,
  } = props;
  const [fullscreen, setFullscreen] = React.useState(false);
  // "expand" comes from a 3D scene's own toolbar: open the full-screen view instead of reporting it to the host.
  const forwardAction = React.useMemo(
    () => (a: { action: string; payload: Record<string, unknown> }) => {
      if (a.action === "expand") { setFullscreen(true); return; }
      onAction?.({ ...a, artifactId: artifact.id });
    },
    [onAction, artifact.id],
  );
  const effectivePresentation = artifact.camouflage ? "seamless" : presentation;

  const [tab, setTab] = React.useState<ArtifactTab>(defaultTab);
  const [copied, setCopied] = React.useState(false);
  // Bumped by the "Re-run" action to force the preview iframe to reload and
  // re-execute scripts/games from scratch.
  const [runSignal, setRunSignal] = React.useState(0);
  const onRerun = React.useCallback(() => setRunSignal((n) => n + 1), []);

  const streaming = artifact.status === "streaming";
  const errored = artifact.status === "error";
  // While streaming, feed the raw growing HTML to the preview's progressive
  // balancer (it repairs each partial frame into a valid, renderable document).
  // The accumulated raw stream beats the server's coarser snapshots here; we
  // fall back to a snapshot only if no raw deltas have arrived (buffered model).
  // A live 3D build keeps its frame: the document never changes (so nothing reloads or flickers); the build steps stream into it.
  const previewHtml = artifact.live?.baseHtml || artifact.html || artifact.snapshot;
  // The empty stage is complete HTML. Projecting it as partial prose suppresses the empty div and delays the engine.
  const projectHtml = streaming && !artifact.live && artifact.source?.template !== "scene3d";
  const liveOps = artifact.live?.ops;
  const sourceHtml = artifact.html || artifact.snapshot;

  const onCopy = React.useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    navigator.clipboard.writeText(sourceHtml).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      },
      () => {},
    );
  }, [sourceHtml]);

  const onDownload = React.useCallback(() => {
    if (typeof document === "undefined") return;
    const blob = new Blob([sourceHtml], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName =
      artifact.title.replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "artifact";
    a.href = url;
    a.download = `${safeName}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }, [sourceHtml, artifact.title]);

  // Export to PDF via the browser's native print pipeline ("Save as PDF").
  // Renders the sanitized artifact into a hidden, same-origin iframe and prints
  // just that frame — no extra dependencies, no scripts in the printed output.
  const onDownloadPdf = React.useCallback(() => {
    if (typeof document === "undefined" || !sourceHtml) return;
    const printable = buildSrcDoc(sourceHtml, {
      sanitize: true,
      seamless: false,
      sanitizeOptions: previewOptions,
    });
    const frame = document.createElement("iframe");
    Object.assign(frame.style, {
      position: "fixed",
      right: "0",
      bottom: "0",
      width: "0",
      height: "0",
      border: "0",
      opacity: "0",
    } satisfies Partial<CSSStyleDeclaration>);
    frame.setAttribute("aria-hidden", "true");
    frame.title = `${artifact.title} (PDF)`;
    frame.srcdoc = printable;

    const remove = () => {
      if (document.body.contains(frame)) frame.remove();
    };
    frame.onload = () => {
      const win = frame.contentWindow;
      if (!win) return remove();
      win.addEventListener?.("afterprint", () => setTimeout(remove, 300));
      try {
        win.focus();
        win.print();
      } catch {
        remove();
      }
      // Safety net if afterprint never fires (some browsers).
      setTimeout(remove, 60_000);
    };
    document.body.appendChild(frame);
  }, [sourceHtml, artifact.title, previewOptions]);

  // Seamless ("camouflage") presentation: a transparent, chromeless iframe that
  // sits inline like native chat content — no card frame, no window, no border.
  // A faint action row appears only on hover so the clean UI stays clean.
  if (effectivePresentation === "seamless") {
    // Generative UI stays clean: no floating action row. (A 3D scene has its own Expand button in its toolbar.)
    const seamlessMode = props.seamlessActions && props.seamlessActions !== "auto" ? props.seamlessActions : "none";
    return (
      <div className={`aha-scope${className ? ` ${className}` : ""}`} data-nx-artifact={artifact.id}>
        <div className="aha-seamless">
          <HtmlArtifactPreview
            html={previewHtml}
            liveOps={liveOps}
            streaming={projectHtml}
            errored={errored}
            title={artifact.title}
            theme={theme}
            bare
            options={{ minHeight: 0, ...previewOptions }}
            reloadSignal={runSignal}
            onAction={forwardAction}
          />
          {showToolbar && !streaming && seamlessMode !== "none" && (
            <div className="aha-seamless-actions">
              {seamlessMode === "all" && (
                <button type="button" className="aha-iconbtn" onClick={onRerun} title="Re-run" aria-label="Re-run artifact">
                  {RERUN_ICON}
                </button>
              )}
              {seamlessMode === "all" && allowCopy && (
                <button type="button" className="aha-iconbtn" onClick={onCopy} title="Copy HTML" aria-label="Copy HTML">
                  {copied ? CHECK_ICON : COPY_ICON}
                </button>
              )}
              {seamlessMode === "all" && allowPdf && (
                <button type="button" className="aha-iconbtn" onClick={onDownloadPdf} title="Download PDF" aria-label="Download PDF">
                  {PDF_ICON}
                </button>
              )}
              {allowFullscreen && (
                <button type="button" className="aha-iconbtn" onClick={() => setFullscreen(true)} title="Fullscreen" aria-label="Fullscreen">
                  {EXPAND_ICON}
                </button>
              )}
            </div>
          )}
        </div>

        {allowFullscreen && (
          <HtmlArtifactModal open={fullscreen} onClose={() => setFullscreen(false)} title={artifact.title} onViewChange={onRerun} surface={theme?.background}>
            <HtmlArtifactPreview
              html={previewHtml}
              liveOps={liveOps}
              streaming={projectHtml}
              errored={errored}
              title={artifact.title}
              theme={theme}
              bare
              options={{ ...previewOptions, autoResize: false, minHeight: 640, maxHeight: 100000 }}
              reloadSignal={runSignal}
              onAction={forwardAction}
            />
          </HtmlArtifactModal>
        )}
      </div>
    );
  }

  return (
    <div className={`aha-scope${className ? ` ${className}` : ""}`} data-nx-artifact={artifact.id}>
      <div
        className="aha-card"
        data-variant={variant}
        style={{ ["--aha-radius" as string]: `${RADIUS[radius]}px` }}
      >
        {showToolbar && (
          <HtmlArtifactToolbar
            title={artifact.title}
            tab={tab}
            onTabChange={setTab}
            allowCopy={allowCopy}
            allowDownload={allowDownload}
            allowPdf={allowPdf}
            allowFullscreen={allowFullscreen}
            copied={copied}
            streaming={streaming}
            onCopy={onCopy}
            onDownload={onDownload}
            onDownloadPdf={onDownloadPdf}
            onFullscreen={() => setFullscreen(true)}
            onRerun={onRerun}
          />
        )}

        {tab === "preview" ? (
          <HtmlArtifactPreview
            html={previewHtml}
            liveOps={liveOps}
            streaming={projectHtml}
            errored={errored}
            title={artifact.title}
            theme={theme}
            options={previewOptions}
            reloadSignal={runSignal}
            onAction={forwardAction}
          />
        ) : (
          <HtmlArtifactCodeView
            html={sourceHtml}
            maxHeight={previewOptions?.maxHeight ?? 900}
          />
        )}
      </div>

      {allowFullscreen && (
        <HtmlArtifactModal
          open={fullscreen}
          onClose={() => setFullscreen(false)}
          title={artifact.title}
          onViewChange={onRerun}
        >
          <HtmlArtifactPreview
            html={previewHtml}
            liveOps={liveOps}
            streaming={projectHtml}
            errored={errored}
            title={artifact.title}
            theme={theme}
            options={{
              ...previewOptions,
              autoResize: false,
              minHeight: 640,
              maxHeight: 100000,
            }}
            reloadSignal={runSignal}
            onAction={forwardAction}
          />
        </HtmlArtifactModal>
      )}
    </div>
  );
}

const COPY_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="9" y="9" width="13" height="13" rx="2.5" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);
const CHECK_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="20 6 9 17 4 12" />
  </svg>
);
const EXPAND_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="15 3 21 3 21 9" /><polyline points="9 21 3 21 3 15" /><line x1="21" y1="3" x2="14" y2="10" /><line x1="3" y1="21" x2="10" y2="14" />
  </svg>
);
const RERUN_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
  </svg>
);
const PDF_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><path d="M9 15h1.2a1.3 1.3 0 0 0 0-2.6H9V18" /><path d="M15.5 12.4H14V18" /><path d="M14 15.4h1.3" />
  </svg>
);
