"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ACCEPT, LIMITS, describeAttachment, readAttachment, type Attachment } from "../lib/attachments";
import { importModel, isCompanionFile, isModelFile } from "../lib/model-import";

interface ComposerProps {
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop?: () => void;
  busy?: boolean;
  placeholder?: string;
  providerLabel?: string;
  onConfigure?: () => void;
  /** Rendered in the bottom toolbar beside the send button (agent controls and model picker). */
  leading?: React.ReactNode;
  autoFocus?: boolean;
  /** The roomier first-screen composer. */
  large?: boolean;
  /** False when the selected model cannot read images: attached images get a caution. */
  canSeeImages?: boolean;
  /** Files kept for the whole chat (data and documents attached earlier), shown so they can be dropped. */
  kept?: Attachment[];
  onDropKept?: (name: string) => void;
}

type Pending =
  | { id: string; name: string; state: "reading" }
  | { id: string; name: string; state: "ready"; file: Attachment }
  | { id: string; name: string; state: "error"; error: string };

function FileIcon({ kind }: { kind: string }) {
  return (
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px] bg-[var(--bui-hover)] text-[var(--bui-ink-2)]" aria-hidden>
      {kind === "data" ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M3 10h18M9 4v16" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5M9 13h6M9 17h4" />
        </svg>
      )}
    </span>
  );
}

/**
 * Beautiful UI Prompt Bar: roomy full-width top textarea with zero focus clipping,
 * clean bottom action bar for attachments, agent/model controls and a crisp rounded-square send button.
 */
export function Composer({
  onSend,
  onStop,
  busy = false,
  placeholder = "Ask anything",
  providerLabel,
  onConfigure,
  leading,
  autoFocus,
  large = false,
  canSeeImages = true,
  kept = [],
  onDropKept,
}: ComposerProps) {
  const [value, setValue] = useState("");
  const [files, setFiles] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(220, Math.max(large ? 52 : 36, el.scrollHeight))}px`;
  }, [value, large]);

  const add = (list: FileList | File[]) => {
    const picked = Array.from(list);
    // A 3D model and the files picked with it (its .bin, .mtl and textures) open as one model, in this browser only.
    const models = picked.filter(isModelFile).slice(0, Math.max(0, LIMITS.files - files.length));
    const companions = models.length ? picked.filter((f) => !isModelFile(f) && isCompanionFile(f)) : [];
    for (const model of models) {
      const id = `${model.name}-${model.size}-${Math.random().toString(36).slice(2, 7)}`;
      setFiles((f) => [...f, { id, name: model.name, state: "reading" }]);
      importModel(model, companions).then(
        (m) => setFiles((f) => f.map((x) => (x.id === id ? { id, name: model.name, state: "ready", file: { kind: "model", name: m.name, text: m.summary, note: m.note, size: model.size } } : x))),
        (e: unknown) => setFiles((f) => f.map((x) => (x.id === id ? { id, name: model.name, state: "error", error: e instanceof Error ? e.message : "Could not open this model." } : x))),
      );
    }
    const incoming = picked.filter((f) => !models.includes(f) && !companions.includes(f)).slice(0, Math.max(0, LIMITS.files - files.length - models.length));
    for (const raw of incoming) {
      const file =
        !raw.name || /^image\.(png|jpe?g|gif|webp)$/i.test(raw.name)
          ? new File([raw], `pasted-${new Date().toTimeString().slice(0, 8).replace(/:/g, "")}.${(raw.type.split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: raw.type })
          : raw;
      const id = `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`;
      setFiles((f) => [...f, { id, name: file.name, state: "reading" }]);
      readAttachment(file).then(
        (a) => setFiles((f) => f.map((x) => (x.id === id ? { id, name: file.name, state: "ready", file: a } : x))),
        (e: unknown) =>
          setFiles((f) =>
            f.map((x) =>
              x.id === id
                ? { id, name: file.name, state: "error", error: e instanceof Error ? e.message : "Could not read this file." }
                : x,
            ),
          ),
      );
    }
  };

  const [announce, setAnnounce] = useState("");
  const addRef = useRef(add);
  useEffect(() => { addRef.current = add; });

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t !== ref.current && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const dt = e.clipboardData;
      if (!dt) return;
      const list = dt.files.length
        ? Array.from(dt.files)
        : Array.from(dt.items)
            .filter((i) => i.kind === "file")
            .map((i) => i.getAsFile())
            .filter((f): f is File => Boolean(f));
      if (!list.length) return;
      e.preventDefault();
      addRef.current(list);
      setAnnounce(
        `${list.length} file${list.length === 1 ? "" : "s"} attached: ${list
          .map((f) => (!f.name || /^image\.(png|jpe?g|gif|webp)$/i.test(f.name) ? "pasted image" : f.name))
          .join(", ")}`,
      );
      ref.current?.focus();
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const ready = files.flatMap((f) => (f.state === "ready" ? [f.file] : []));
  const reading = files.some((f) => f.state === "reading");
  const images = ready.filter((a) => a.kind === "image").length;
  const canSubmit = (Boolean(value.trim()) || ready.length > 0) && !reading;

  const submit = () => {
    const text = value.trim();
    if ((!text && !ready.length) || busy || reading) return;
    setValue("");
    setFiles([]);
    onSend(text || (images ? "What is in this image?" : "Summarize this and show it in the best way."), ready);
  };

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          setDragging(false);
          add(e.dataTransfer.files);
        }
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.focus();
        }}
        className={`bui-composer-shell overflow-visible px-3 pb-2.5 pt-3 transition ${
          dragging ? "ring-2 ring-[var(--bui-accent)]" : ""
        }`}
      >
        {(files.length > 0 || kept.length > 0) && (
          <div className="mb-2 flex flex-wrap gap-2 px-1">
            {kept.map((k) => (
              <span
                key={`kept-${k.name}`}
                className="flex items-center gap-2 rounded-[10px] border border-[var(--bui-line)] bg-[var(--bui-inset)] py-1 pl-1 pr-2 text-[12px] text-[var(--bui-ink-2)]"
                title="Kept for this chat: every message can use it"
              >
                <FileIcon kind={k.kind} />
                <span className="max-w-[10rem] truncate font-medium text-[var(--bui-ink)]">{k.name}</span>
                <span className="text-[var(--bui-ink-3)]">in chat</span>
                {onDropKept ? (
                  <button
                    type="button"
                    onClick={() => onDropKept(k.name)}
                    aria-label={`Stop using ${k.name}`}
                    className="grid h-5 w-5 place-items-center rounded-full text-[var(--bui-ink-3)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
                  >
                    ×
                  </button>
                ) : null}
              </span>
            ))}
            {files.map((f) => (
              <span
                key={f.id}
                className={`relative flex items-center gap-2 rounded-[10px] border py-1 pl-1 pr-7 text-[12px] ${
                  f.state === "error"
                    ? "border-[var(--bui-red)]/40 bg-[var(--bui-red-tint)] text-[var(--bui-red)]"
                    : "border-[var(--bui-line)] bg-[var(--bui-inset)] text-[var(--bui-ink)]"
                }`}
              >
                {f.state === "ready" && f.file.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.file.dataUrl} alt="" className="h-8 w-8 rounded-[7px] object-cover" />
                ) : f.state === "reading" ? (
                  <span className="grid h-8 w-8 place-items-center">
                    <span className="h-3.5 w-3.5 animate-[lov-spin_0.9s_linear_infinite] rounded-full border-[1.5px] border-[var(--bui-line-strong)] border-t-[var(--bui-ink)]" />
                  </span>
                ) : (
                  <FileIcon kind={f.state === "ready" ? f.file.kind : "text"} />
                )}
                <span className="min-w-0">
                  <span className="block max-w-[11rem] truncate font-medium">{f.name}</span>
                  <span className="block max-w-[14rem] truncate text-[11px] text-[var(--bui-ink-3)]">
                    {f.state === "error" ? f.error : f.state === "reading" ? "Reading..." : describeAttachment(f.file)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))}
                  aria-label={`Remove ${f.name}`}
                  className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full text-[var(--bui-ink-3)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Full-width top textarea so long prompts and placeholders never clip */}
        <textarea
          ref={ref}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          placeholder={placeholder}
          aria-label="Message"
          className={`block w-full resize-none border-0 bg-transparent px-1.5 py-0.5 leading-relaxed text-[var(--bui-ink)] outline-none placeholder:text-[var(--bui-ink-3)] ${
            large ? "min-h-[52px] text-[15.5px]" : "min-h-[36px] text-[14.5px]"
          }`}
          style={{ scrollbarWidth: "thin" }}
        />

        {/* Bottom action bar */}
        <div className="mt-2 flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => picker.current?.click()}
              disabled={files.length >= LIMITS.files}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)] disabled:opacity-35"
              title="Attach images, PDFs, data (CSV, JSON) or a 3D model"
              aria-label="Attach files"
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M12 5v14M5 12h14" />
              </svg>
            </button>
            <input
              ref={picker}
              type="file"
              accept={ACCEPT}
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) add(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {leading}
            {onConfigure && !leading ? (
              <button
                type="button"
                onClick={onConfigure}
                title="Model settings"
                className="hidden h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12.5px] font-medium text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)] sm:flex"
              >
                {providerLabel ?? "Connect a model"}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
            ) : null}

            {busy ? (
              <button
                type="button"
                onClick={onStop}
                className="grid h-8 w-8 place-items-center rounded-[9px] bg-[var(--bui-ink)] text-[var(--bui-page)] transition-opacity hover:opacity-85"
                title="Stop"
                aria-label="Stop"
              >
                <span className="h-2.5 w-2.5 rounded-[2px] bg-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSubmit}
                className="board-btn board-btn-primary netra-send"
                title={reading ? "Reading your files..." : "Send"}
                aria-label="Send"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <line x1="12" y1="19" x2="12" y2="5" />
                  <polyline points="5 12 12 5 19 12" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </form>

      <span className="sr-only" aria-live="polite">{announce}</span>
      {images > 0 && !canSeeImages ? (
        <p className="mt-2 flex items-center justify-center gap-1.5 text-[12px] text-[var(--bui-orange)]" role="alert">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 9v4M12 17h.01" />
            <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          </svg>
          This model cannot read images. Pick one with the image icon, or it will answer from your text only.
        </p>
      ) : null}
    </div>
  );
}
