"use client";

import { readReasoning, writeReasoning, REASONING_EFFORTS, REASONING_LABELS, type ReasoningEffort } from "../lib/reasoning";
import { useEffect, useRef, useState } from "react";
import type { SharedInfo } from "../lib/connection";
import { modelLabelFor, type ModelInfo, type ModelTier } from "../lib/models";
import { formatDuration } from "../lib/connection";

interface Props {
  shared: SharedInfo;
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  onConfigure?: () => void;
  effort?: ReasoningEffort;
}

const TITLES: Record<ModelTier, string> = { go: "OpenCode Go", free: "Free on OpenCode Go" };

/** Beautiful UI shared-model popover with thinking selector and BYOK shortcut. */
export function ModelPicker({ shared, value, onChange, disabled, onConfigure, effort = "auto" }: Props) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(0);
  const [place, setPlace] = useState<{ up: boolean; maxH: number }>({ up: true, maxH: 420 });
  useEffect(() => { if (open) setNow(Date.now()); }, [open]); // eslint-disable-line react-hooks/set-state-in-effect
  const ref = useRef<HTMLDivElement | null>(null);
  const models = shared.models;
  const current = value || shared.model;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!models) return null;
  const pick = (m: ModelInfo) => { onChange(m.id); setOpen(false); };
  const unlimited = Boolean(shared.unlimited);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const below = window.innerHeight - r.bottom - 16, above = r.top - 16;
          const up = above > below;
          setPlace({ up, maxH: Math.max(220, Math.min(460, up ? above : below)) });
          setOpen((o) => !o);
        }}
        title="Choose a model"
        className={`flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12.5px] font-medium transition-colors disabled:opacity-40 ${
          open
            ? "bg-[var(--bui-hover-2)] text-[var(--bui-ink)]"
            : "text-[var(--bui-ink-2)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
        }`}
      >
        <span className="max-w-[8rem] truncate sm:max-w-[11rem]">{modelLabelFor(current)}</span>
        {effort !== "auto" ? (
          <span
            className="rounded-full bg-[var(--bui-accent-tint)] px-1.5 py-px text-[11px] font-medium capitalize text-[var(--bui-accent-ink)]"
            title={`Thinking: ${REASONING_LABELS[effort]}`}
          >
            {REASONING_LABELS[effort]}
          </span>
        ) : null}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div
          role="listbox"
          aria-label="Models"
          style={{ maxHeight: place.maxH, boxShadow: "var(--bui-shadow-overlay)" }}
          className={`absolute right-0 z-50 w-[min(20rem,88vw)] ${place.up ? "bottom-full mb-2" : "top-full mt-2"} overflow-y-auto rounded-[16px] bg-[var(--bui-surface)] p-1.5`}
        >
          {(["go", "free"] as ModelTier[]).map((tier) => {
            const t = shared.tiers?.[tier];
            return (
              <div key={tier} className="mb-1 last:mb-0">
                <div className="sticky top-0 z-10 flex items-baseline justify-between bg-[var(--bui-surface)] px-2.5 pb-1 pt-2 text-[11.5px] text-[var(--bui-ink-3)]">
                  <span className="font-medium">{TITLES[tier]}</span>
                  {t && !unlimited ? (
                    <span className="tabular-nums text-[11px]">
                      {t.remaining} of {t.limit} left{t.resetAt && t.remaining < t.limit ? ` · resets ${formatDuration(Math.max(0, (t.resetAt - now) / 1000))}` : ""}
                    </span>
                  ) : null}
                </div>
                {models[tier].map((m) => (
                  <button
                    key={`${tier}:${m.id}`}
                    role="option"
                    aria-selected={m.id === current}
                    type="button"
                    onClick={() => pick(m)}
                    className={`flex w-full items-center justify-between gap-3 rounded-[10px] px-2.5 py-2 text-left transition-colors ${
                      m.id === current
                        ? "bg-[var(--bui-hover-2)] text-[var(--bui-ink)]"
                        : "text-[var(--bui-ink-2)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 truncate text-[13px] font-medium">
                        {m.label}
                        {m.vision ? (
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Reads images" className="shrink-0 text-[var(--bui-ink-3)]">
                            <title>Reads images</title>
                            <rect x="3" y="3" width="18" height="18" rx="3" />
                            <circle cx="9" cy="9" r="1.6" />
                            <path d="m21 15-4.5-4.5L6 21" />
                          </svg>
                        ) : null}
                      </span>
                      <span className="block truncate text-[11.5px] text-[var(--bui-ink-3)]">{m.note ?? m.family}</span>
                    </span>
                    {m.id === current ? (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0 text-[var(--bui-accent)]">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    ) : null}
                  </button>
                ))}
              </div>
            );
          })}
          <ThinkingControl />
          {onConfigure ? (
            <button
              type="button"
              onClick={() => { setOpen(false); onConfigure(); }}
              className="mt-1 flex w-full items-center justify-between rounded-[10px] border-t border-[var(--bui-line-soft)] px-2.5 py-2.5 text-left text-[12.5px] font-medium text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
            >
              Use your own API key
              <span aria-hidden>→</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** Thinking effort segmented control styled in Beautiful UI. */
export function ThinkingControl() {
  const [effort, setEffort] = useState<ReasoningEffort>(() => readReasoning());
  return (
    <div className="mt-1 border-t border-[var(--bui-line-soft)] px-2 pb-1 pt-2.5">
      <div className="mb-1.5 flex items-baseline justify-between text-[11.5px]">
        <span className="font-medium text-[var(--bui-ink)]">Thinking</span>
        <span className="text-[var(--bui-ink-3)]">
          {effort === "auto" ? "thinks as hard as each question needs" : effort === "instant" ? "fastest" : effort === "high" ? "most careful" : effort === "medium" ? "careful" : "a little"}
        </span>
      </div>
      <div role="radiogroup" aria-label="Thinking level" className="grid grid-cols-5 gap-1 rounded-[10px] bg-[var(--bui-inset)] p-1">
        {REASONING_EFFORTS.map((e) => (
          <button
            key={e}
            type="button"
            role="radio"
            aria-checked={effort === e}
            onClick={() => { setEffort(e); writeReasoning(e); }}
            className={`rounded-[7px] py-1.5 text-[12px] font-medium transition-colors ${
              effort === e
                ? "bg-[var(--bui-surface)] text-[var(--bui-ink)]"
                : "text-[var(--bui-ink-3)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
            }`}
            style={effort === e ? { boxShadow: "var(--bui-shadow-btn)" } : undefined}
          >
            {REASONING_LABELS[e]}
          </button>
        ))}
      </div>
    </div>
  );
}
