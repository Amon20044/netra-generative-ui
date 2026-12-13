"use client";

import { friendlyError } from "../lib/connection";
import { FallbackNote, OutOfFuel } from "./OutOfFuel";
import { useEffect, useMemo, useRef, useState } from "react";
import { AgentTrailView, HtmlArtifactCard, RunWorkspaceView, ArtifactBoundary } from "netra-engine/client";
import { ModelViewer } from "./ModelViewer";
import { importedModel } from "../lib/model-import";
import { attachedImage } from "../lib/attachments";
import type { ArtifactAction, ArtifactTheme, ChatMessage, HtmlArtifact, HtmlArtifactCardProps, RunCommand, VisualReviewState } from "netra-engine/client";
import { Markdown } from "./Markdown";
import { NetraLogo } from "./NetraLogo";
import { CHAT_THEMES } from "../lib/theme";

const CARD_PROPS: Omit<HtmlArtifactCardProps, "artifact"> = {
  variant: "glass",
  radius: "3xl",
  previewOptions: {
    allowExternalFonts: true,
    autoResize: true,
    maxHeight: 100000,
    debounceMs: 0,
    allowStyleTags: true,
    allowInlineStyles: true,
    allowVideoEmbeds: true,
    allowScripts: true,
    allowModuleImports: true,
  },
};

function UserMessageBubble({ content }: { content: string }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);

  useEffect(() => {
    const node = contentRef.current;
    if (!node) return;
    const updateOverflow = () => {
      const styles = getComputedStyle(node);
      const fontSize = Number.parseFloat(styles.fontSize) || 14.5;
      const lineHeight = Number.parseFloat(styles.lineHeight) || fontSize * 1.625;
      setCanExpand(node.scrollHeight > lineHeight * 7 + 1);
    };
    updateOverflow();
    const observer = new ResizeObserver(updateOverflow);
    observer.observe(node);
    return () => observer.disconnect();
  }, [content, expanded]);

  return (
    <div
      className="relative max-w-[82%] rounded-[18px] rounded-br-[6px] bg-[var(--bui-surface)] px-4 py-2.5 text-[14.5px] leading-relaxed text-[var(--bui-ink)]"
      style={{ boxShadow: "var(--bui-shadow-card)" }}
    >
      <div
        ref={contentRef}
        className={`whitespace-pre-wrap break-words transition-[max-height] duration-200 ease-out ${canExpand ? "pr-7" : ""}`}
        style={{ maxHeight: expanded ? "none" : "calc(7 * 1.625em)", overflow: "hidden" }}
      >
        {content}
      </div>
      {canExpand ? (
        <>
          {!expanded ? (
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-11 rounded-b-[18px]"
              style={{ background: "linear-gradient(to top, var(--bui-surface), transparent)" }}
            />
          ) : null}
          <button
            type="button"
            aria-label={expanded ? "Collapse message" : "Expand message"}
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
            className="absolute bottom-1.5 right-2 grid size-6 place-items-center rounded-full bg-[var(--bui-hover)] text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover-2)] hover:text-[var(--bui-ink)]"
            style={{ boxShadow: "var(--bui-shadow-hairline)" }}
          >
            <span
              aria-hidden="true"
              className={`block size-2 border-b-2 border-r-2 border-current transition-transform ${
                expanded ? "-translate-y-0.5 rotate-[225deg]" : "translate-y-[-1px] rotate-45"
              }`}
            />
          </button>
        </>
      ) : null}
    </div>
  );
}

/**
 * One chat message styled in Beautiful UI: crisp right-aligned user bubble,
 * assistant trace wrapped in .bui-trace, markdown prose, and dynamically themed
 * seamless artifacts that stay 100% transparent in both dark and light modes.
 */
export function ChatMessageRow({
  message,
  artifact,
  artifacts,
  reviews,
  artifactTheme = CHAT_THEMES.dark,
  onAction,
  working = false,
  onRunCommand,
  onRetry,
  onAddKey,
  hideError = false,
}: {
  message: ChatMessage;
  artifact?: HtmlArtifact;
  artifacts?: Record<string, HtmlArtifact>;
  reviews?: Record<string, VisualReviewState>;
  artifactTheme?: ArtifactTheme;
  onAction?: (action: ArtifactAction) => void;
  working?: boolean;
  onRunCommand?: (command: RunCommand) => void;
  onRetry?: () => void;
  /** Opens Connections (shown when the failure is fixed by bringing a key). */
  onAddKey?: () => void;
  hideError?: boolean;
}) {
  const seamlessProps = useMemo<Omit<HtmlArtifactCardProps, "artifact">>(
    () => ({
      ...CARD_PROPS,
      presentation: "seamless",
      theme: artifactTheme,
      previewOptions: {
        ...CARD_PROPS.previewOptions,
        minHeight: 0,
      },
    }),
    [artifactTheme],
  );

  if (message.role === "user") {
    // A 3D model the user opened from their device shows here, in their turn, for as long as this tab has it.
    const attached = /\n\nAttached: (.+)$/.exec(message.content);
    const names = attached?.[1]?.split(", ") ?? [];
    const models = names.filter((n) => importedModel(n));
    // Pictures show as pictures and other files as small chips; the bubble keeps only what was typed.
    const images = names.map((n) => ({ n, src: attachedImage(n) })).filter((x): x is { n: string; src: string } => Boolean(x.src));
    const others = names.filter((n) => !models.includes(n) && !images.some((i) => i.n === n));
    const typed = attached ? message.content.slice(0, attached.index) : message.content;
    return (
      <div className="lov-msg py-2.5">
        {images.length || others.length ? (
          <div className="mb-2 flex flex-wrap justify-end gap-2">
            {images.map(({ n, src }) => (
              // eslint-disable-next-line @next/next/no-img-element -- a local data URL the user just attached
              <img key={n} src={src} alt={n} title={n} className="max-h-48 max-w-[min(70%,320px)] rounded-[14px] border border-[var(--bui-line)] object-cover" style={{ boxShadow: "var(--bui-shadow-card)" }} />
            ))}
            {others.map((n) => (
              <span key={n} className="inline-flex max-w-[60%] items-center gap-1.5 truncate rounded-full border border-[var(--bui-line)] bg-[var(--bui-surface)] px-3 py-1 text-[12.5px] text-[var(--bui-ink-2)]">{n}</span>
            ))}
          </div>
        ) : null}
        {typed.trim() ? (
          <div className="flex justify-end">
            <UserMessageBubble content={typed} />
          </div>
        ) : null}
        {models.map((n) => (
          <div key={n} className="mt-2.5 sm:pl-[40px]">
            <ModelViewer name={n} />
          </div>
        ))}
      </div>
    );
  }

  if (message.parts) {
    return (
      <div className="lov-msg flex gap-2.5 py-2.5 sm:gap-3.5 sm:py-3.5">
        <div className="mt-0.5 hidden shrink-0 sm:block">
          <NetraLogo size={26} title="" />
        </div>
        <div className="min-w-0 flex-1 space-y-4 pt-0.5">
          {message.run?.lastSeq ? (
            <div className="bui-trace">
              <RunWorkspaceView
                run={message.run}
                working={working}
                onCommand={working ? onRunCommand : undefined}
                className="text-[var(--bui-ink-2)]"
              />
            </div>
          ) : message.stages?.length ? (
            <div className="bui-trace">
              <AgentTrailView stages={message.stages} working={working} className="text-[var(--bui-ink-2)]" />
            </div>
          ) : null}

          {message.parts.map((part, i) => {
            if (part.type === "text") {
              return part.text.trim() === "" ? null : (
                <div key={`t${i}`} className="text-[var(--bui-ink)]">
                  <Markdown content={part.text} />
                </div>
              );
            }
            const a = artifacts?.[part.artifactId];
            if (!a || (a.html.trim() === "" && a.snapshot.trim() === "")) return null;
            return (
              <ArtifactBoundary key={part.artifactId} source={a.html || a.snapshot} title={a.title}>
                <ReviewedVisual
                  artifact={a}
                  review={reviews?.[part.artifactId]}
                  seamlessProps={seamlessProps}
                  onAction={onAction}
                />
                {a.conflict ? (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-[var(--bui-orange)]" role="status">
                    <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                    This visual changed while your edit was on its way, so the newer version was kept. Ask again to apply &ldquo;{a.conflict.reason}&rdquo;.
                  </p>
                ) : null}
              </ArtifactBoundary>
            );
          })}
          {message.usage?.fallback && !working ? <FallbackNote resetAt={message.usage.fallback.resetAt} /> : null}
        {message.error && !working && !hideError ? <StoppedNote error={message.error} onRetry={onRetry} onAddKey={onAddKey} /> : null}
        </div>
      </div>
    );
  }

  const hasText = message.content.trim() !== "";
  const hasArtifact = Boolean(artifact && (artifact.html.trim() !== "" || artifact.snapshot.trim() !== ""));
  const camouflage = artifact?.camouflage ?? message.mode === "generative_ui";
  const artifactProps = camouflage ? seamlessProps : CARD_PROPS;

  return (
    <div className="lov-msg flex gap-2.5 py-2.5 sm:gap-3.5 sm:py-3.5">
      <div className="mt-0.5 hidden shrink-0 sm:block">
        <NetraLogo size={26} title="" />
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        {hasText ? (
          <div className="text-[var(--bui-ink)]">
            <Markdown content={message.content} />
          </div>
        ) : null}
        {hasArtifact && artifact ? (
          <HtmlArtifactCard artifact={artifact} {...artifactProps} onAction={onAction} />
        ) : null}
        {message.usage?.fallback && !working ? <FallbackNote resetAt={message.usage.fallback.resetAt} /> : null}
        {message.error && !working && !hideError ? <StoppedNote error={message.error} onRetry={onRetry} onAddKey={onAddKey} /> : null}
      </div>
    </div>
  );
}

function StoppedNote({ error, onRetry, onAddKey }: { error: { message: string; code?: string }; onRetry?: () => void; onAddKey?: () => void }) {
  const friendly = friendlyError(error);
  if (friendly?.kind === "fuel") return <OutOfFuel retryAfterSec={friendly.retryAfterSec} onRetry={onRetry} onAddKey={onAddKey} />;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-[12px] border border-[var(--bui-line)] bg-[var(--bui-surface)] px-3.5 py-2.5 text-[13px]"
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--bui-orange)]" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-[var(--bui-ink)]">{friendly?.title ?? "This answer stopped early"}</p>
        <p className="text-[12.5px] text-[var(--bui-ink-2)]">{friendly?.message ?? "Anything that arrived is kept."}</p>
      </div>
      {friendly?.needsKey && onAddKey ? (
        <button
          type="button"
          onClick={onAddKey}
          className="h-8 rounded-[9px] bg-[var(--bui-surface)] px-3 text-[12.5px] font-medium text-[var(--bui-ink)] transition-colors hover:bg-[var(--bui-hover)]"
          style={{ boxShadow: "var(--bui-shadow-btn)" }}
        >
          Add your own key
        </button>
      ) : null}
      {onRetry && (friendly?.canRetry ?? true) ? (
        <button
          type="button"
          onClick={onRetry}
          className="h-8 rounded-[9px] bg-[var(--bui-hover)] px-3 text-[12.5px] font-medium text-[var(--bui-ink)] transition-colors hover:bg-[var(--bui-hover-2)]"
          style={{ boxShadow: "var(--bui-shadow-hairline)" }}
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}

function ReviewNote({
  review,
  revision,
  reason,
  original,
  onToggleOriginal,
}: {
  review?: VisualReviewState;
  revision?: number;
  reason?: string;
  original: boolean;
  onToggleOriginal: () => void;
}) {
  const [open, setOpen] = useState(false);
  if (!review && !revision) return null;
  const passes = review?.passes ?? [];
  const kept = passes.filter((p) => p.accepted);
  const busy = review?.state === "checking" || review?.state === "fixing" || review?.state === "judging";
  const left = review?.issues.length ?? 0;
  const before = passes[0]?.issuesBefore ?? 0;
  const pass = passes.length + 1;
  const label = busy
    ? review?.state === "checking"
      ? "Checking every state in a browser..."
      : review?.state === "judging"
        ? `Pass ${pass} · testing the new version against this one...`
        : `Pass ${pass} · improving${left ? ` (${left} to fix)` : " the design"}...`
    : review?.state === "improved"
      ? passes.length
        ? `${kept.length} improvement${kept.length === 1 ? "" : "s"} kept from ${passes.length} pass${passes.length === 1 ? "" : "es"}${before ? ` · ${before} to ${left} problem${left === 1 ? "" : "s"}` : ""}`
        : `Checked and improved · v${review.version}`
      : review?.state === "clean"
        ? "Checked in every state · nothing to fix"
        : review?.state === "kept"
          ? `Checked · ${left} note${left === 1 ? "" : "s"} left, nothing better found`
          : revision
            ? `Improved · v${revision + 1}`
            : null;
  if (!label) return null;
  return (
    <div className="mt-1.5 text-[12px] text-[var(--bui-ink-3)]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          disabled={!passes.length}
          aria-expanded={open}
          className="flex items-center gap-1.5 text-left transition-colors enabled:hover:text-[var(--bui-ink)]"
          title={reason ?? review?.issues.map((i) => i.message).join("\n")}
        >
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              busy ? "animate-pulse bg-[var(--bui-accent)]" : review?.state === "kept" ? "bg-[var(--bui-orange)]" : "bg-[var(--bui-green)]"
            }`}
            aria-hidden
          />
          <span aria-live="polite">{label}</span>
        </button>
        {review?.original && !busy ? (
          <button
            type="button"
            onClick={onToggleOriginal}
            aria-pressed={original}
            className="underline decoration-[var(--bui-line-strong)] underline-offset-2 transition-colors hover:text-[var(--bui-ink)]"
          >
            {original ? "Show the improved version" : "Show the first draft"}
          </button>
        ) : null}
      </div>
      {open ? (
        <ol className="mt-1.5 space-y-1 border-l border-[var(--bui-line)] pl-3">
          {passes.map((p) => (
            <li key={p.pass}>
              <span className={p.accepted ? "text-[var(--bui-green)]" : "text-[var(--bui-ink-3)]"}>
                {p.accepted ? "Kept" : "Not kept"}
              </span>
              {" · "}
              {p.by === "auto" ? "Layout rules" : (p.say ?? "Reviewer")}
              {p.did?.length ? <span className="text-[var(--bui-ink-3)]" title={p.did.join("\n")}>{` · ${p.did.length} edit${p.did.length === 1 ? "" : "s"}`}</span> : null}
              {p.issuesAfter !== null ? ` · ${p.issuesBefore} to ${p.issuesAfter} problems` : ""}
              {p.accepted || !p.reason ? "" : ` · ${p.reason}`}
              <span className="text-[var(--bui-ink-3)]">{` · ${(p.ms / 1000).toFixed(0)}s`}</span>
            </li>
          ))}
          {!busy && review?.issues.map((i, k) => <li key={`left${k}`} className="text-[var(--bui-orange)]">Left: {i.message}</li>)}
        </ol>
      ) : null}
    </div>
  );
}

function ReviewedVisual({
  artifact,
  review,
  seamlessProps,
  onAction,
}: {
  artifact: HtmlArtifact;
  review?: VisualReviewState;
  seamlessProps: Omit<HtmlArtifactCardProps, "artifact">;
  onAction?: (a: ArtifactAction) => void;
}) {
  const [original, setOriginal] = useState(false);
  const showOriginal = original && Boolean(review?.original);
  const shown = showOriginal ? { ...artifact, html: review!.original!, snapshot: review!.original! } : artifact;
  const schemeKey = seamlessProps.theme?.colorScheme ?? "dark";
  return (
    <>
      <HtmlArtifactCard
        key={`${artifact.id}:${schemeKey}:${showOriginal ? "draft" : artifact.revision ?? 0}`}
        artifact={shown}
        {...(artifact.camouflage ? seamlessProps : CARD_PROPS)}
        onAction={onAction}
      />
      <ReviewNote
        review={review}
        revision={artifact.revision}
        reason={artifact.revisionReason}
        original={showOriginal}
        onToggleOriginal={() => setOriginal((v) => !v)}
      />
    </>
  );
}
