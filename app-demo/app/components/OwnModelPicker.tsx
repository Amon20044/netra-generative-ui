"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ThinkingControl } from "./ModelPicker";
import { modelName } from "../lib/connection";
import { REASONING_LABELS, type ReasoningEffort } from "../lib/reasoning";
import type { ProviderConfig } from "../lib/sessions";

interface Props {
  config: ProviderConfig;
  effort?: ReasoningEffort;
  onChange: (modelId: string) => void;
  onConfigure: () => void;
}

const RECENT_KEY = "netra.recentModels";
const readRecent = (provider: string): string[] => {
  try { const all = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "{}") as Record<string, string[]>; return Array.isArray(all[provider]) ? all[provider] : []; } catch { return []; }
};
const writeRecent = (provider: string, id: string) => {
  try {
    const all = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "{}") as Record<string, string[]>;
    all[provider] = [id, ...(all[provider] ?? []).filter((m) => m !== id)].slice(0, 8);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(all));
  } catch { /* non-fatal */ }
};

/** Beautiful UI BYOK model picker popover. */
export function OwnModelPicker({ config, effort = "auto", onChange, onConfigure }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const [fetched, setFetched] = useState<{ key: string; ids: string[] } | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [note, setNote] = useState("");
  const [place, setPlace] = useState<{ up: boolean; maxH: number }>({ up: true, maxH: 420 });
  const ref = useRef<HTMLDivElement | null>(null);
  const current = config.modelId;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const listKey = `${config.provider}|${config.baseURL ?? ""}|${config.apiKey}`;
  const listed = fetched && fetched.key === listKey ? fetched.ids : null;

  const choose = (id: string) => {
    const clean = id.trim();
    if (!clean) return;
    writeRecent(config.provider, clean);
    onChange(clean);
    setQuery("");
    setOpen(false);
  };

  const load = async () => {
    setState("loading"); setNote("");
    try {
      const res = await fetch("/api/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: config.provider, apiKey: config.apiKey, baseURL: config.baseURL }) });
      const data = await res.json() as { models?: string[]; error?: string };
      if (!res.ok || !data.models) throw new Error(data.error || "No models returned.");
      setFetched({ key: listKey, ids: data.models }); setState("idle");
      if (!data.models.length) setNote("The provider returned no models. Type a model ID above.");
    } catch (e) {
      setState("error"); setNote(e instanceof Error ? e.message : "Could not load the list.");
    }
  };

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => {
    const all = listed ?? [];
    return (q ? all.filter((m) => m.toLowerCase().includes(q)) : all).slice(0, 120);
  }, [listed, q]);
  const recents = recent.filter((m) => !q || m.toLowerCase().includes(q));
  const typedIsNew = q && !shown.some((m) => m.toLowerCase() === q) && !recents.some((m) => m.toLowerCase() === q);

  const row = (id: string) => (
    <button
      key={id}
      type="button"
      role="option"
      aria-selected={id === current}
      onClick={() => choose(id)}
      className={`flex w-full items-center justify-between gap-3 rounded-[10px] px-2.5 py-1.5 text-left text-[13px] transition-colors ${
        id === current
          ? "bg-[var(--bui-hover-2)] text-[var(--bui-ink)]"
          : "text-[var(--bui-ink-2)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
      }`}
    >
      <span className="min-w-0 truncate">{id}</span>
      {id === current ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0 text-[var(--bui-accent)]">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : null}
    </button>
  );

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Choose a model"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const below = window.innerHeight - r.bottom - 16, above = r.top - 16, up = above > below;
          setPlace({ up, maxH: Math.max(240, Math.min(480, up ? above : below)) });
          if (!open) setRecent(readRecent(config.provider));
          setOpen((o) => !o);
        }}
        className={`flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12.5px] font-medium transition-colors ${
          open
            ? "bg-[var(--bui-hover-2)] text-[var(--bui-ink)]"
            : "text-[var(--bui-ink-2)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
        }`}
      >
        <span className="max-w-[8rem] truncate sm:max-w-[11rem]">{modelName(current)}</span>
        {effort !== "auto" ? (
          <span className="rounded-full bg-[var(--bui-accent-tint)] px-1.5 py-px text-[11px] font-medium capitalize text-[var(--bui-accent-ink)]" title={`Thinking: ${REASONING_LABELS[effort]}`}>
            {REASONING_LABELS[effort]}
          </span>
        ) : null}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div
          style={{ maxHeight: place.maxH, boxShadow: "var(--bui-shadow-overlay)" }}
          className={`absolute right-0 z-50 flex w-[min(21rem,88vw)] flex-col ${place.up ? "bottom-full mb-2" : "top-full mt-2"} overflow-hidden rounded-[16px] bg-[var(--bui-surface)] p-1.5`}
        >
          <div className="px-1 pb-1.5 pt-1">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type any model ID, then Enter"
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); choose(query || (shown.length === 1 ? shown[0]! : "")); } }}
              spellCheck={false}
              autoComplete="off"
              aria-label="Model ID"
              className="w-full rounded-[10px] border border-[var(--bui-line)] bg-[var(--bui-inset)] px-3 py-2 text-[13px] text-[var(--bui-ink)] outline-none placeholder:text-[var(--bui-ink-3)] focus:border-[var(--bui-line-strong)]"
            />
          </div>
          <div role="listbox" aria-label="Models" className="min-h-0 flex-1 overflow-y-auto">
            {typedIsNew ? (
              <button type="button" onClick={() => choose(query)} className="flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-left text-[13px] text-[var(--bui-accent-ink)] transition-colors hover:bg-[var(--bui-hover)]">
                Use &ldquo;<span className="truncate">{query.trim()}</span>&rdquo;
              </button>
            ) : null}
            {!q && !recents.includes(current) && current ? <div className="mb-1">{row(current)}</div> : null}
            {recents.length > 0 ? <div className="px-2.5 pb-1 pt-1.5 text-[11.5px] font-medium text-[var(--bui-ink-3)]">Recent</div> : null}
            {recents.map(row)}
            {listed && shown.length > 0 ? <div className="px-2.5 pb-1 pt-2 text-[11.5px] font-medium text-[var(--bui-ink-3)]">From your provider{listed.length > shown.length && !q ? ` · ${listed.length}` : ""}</div> : null}
            {shown.filter((m) => !recents.includes(m)).map(row)}
            {listed && q && shown.length === 0 && !typedIsNew ? <div className="px-2.5 py-2 text-[12.5px] text-[var(--bui-ink-3)]">No match.</div> : null}
          </div>
          <div className="mt-1 border-t border-[var(--bui-line-soft)] px-1 pt-1.5">
            <button
              type="button"
              onClick={() => void load()}
              disabled={state === "loading"}
              className="flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-[12.5px] text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)] disabled:opacity-50"
            >
              {state === "loading" ? "Loading models..." : listed ? "Reload provider list" : "Load models from provider"}
              <span aria-hidden>↻</span>
            </button>
            {note ? <div className="px-2.5 pb-1.5 text-[12px] text-[var(--bui-orange)]">{note}</div> : null}
          </div>
          <ThinkingControl />
          <button
            type="button"
            onClick={() => { setOpen(false); onConfigure(); }}
            className="mt-1 flex w-full items-center justify-between rounded-[10px] border-t border-[var(--bui-line-soft)] px-2.5 py-2.5 text-left text-[12.5px] font-medium text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
          >
            Connection settings
            <span aria-hidden>→</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
