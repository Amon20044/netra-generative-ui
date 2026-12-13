"use client";

import { useEffect, useRef, useState } from "react";
import { MODULE_TOGGLES } from "netra-engine/client";
import { DEFAULT_AGENT_PREFS, type AgentPrefs } from "../lib/agent-settings";
import { ThinkingControl } from "./ModelPicker";

interface Props {
  value: AgentPrefs;
  onChange: (next: AgentPrefs) => void;
  disabled?: boolean;
  /** Show the thinking level here (when there is no model menu, e.g. with your own key). */
  thinking?: boolean;
}

/** Beautiful UI popover for toggling agent pipeline modules. */
export function AgentSettings({ value, onChange, disabled, thinking }: Props) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(true);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const off = Object.keys(DEFAULT_AGENT_PREFS).filter((id) => !value[id]).length;
  const set = (id: string, on: boolean) => onChange({ ...value, [id]: on });

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="What the agent does around the drawing"
        onClick={(e) => {
          setUp(e.currentTarget.getBoundingClientRect().top > window.innerHeight / 2);
          setOpen((o) => !o);
        }}
        className={`flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12.5px] font-medium transition-colors disabled:opacity-40 ${
          open
            ? "bg-[var(--bui-hover-2)] text-[var(--bui-ink)]"
            : "text-[var(--bui-ink-2)] hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
        }`}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
          <circle cx="16" cy="6" r="2" />
          <circle cx="10" cy="12" r="2" />
          <circle cx="18" cy="18" r="2" />
        </svg>
        <span className="hidden sm:inline">Agent</span>
        {off > 0 ? (
          <span className="rounded-full bg-[var(--bui-inset)] px-1.5 text-[11px] text-[var(--bui-ink-2)]" aria-label={`${off} switched off`}>
            {off} off
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Agent modules"
          style={{ boxShadow: "var(--bui-shadow-overlay)" }}
          className={`absolute right-0 z-50 w-[min(21rem,88vw)] sm:left-0 sm:right-auto ${up ? "bottom-full mb-2" : "top-full mt-2"} rounded-[16px] bg-[var(--bui-surface)] p-1.5`}
        >
          <p className="px-2.5 pb-1 pt-2 text-[12px] text-[var(--bui-ink-3)]">
            Switch parts of the agent off for faster, cheaper answers.
          </p>
          {MODULE_TOGGLES.map((t) => {
            const child = t.id.startsWith("repair.");
            const blocked = (child && !value.repair) || (t.id === "repair.geometry" && value.build3d === false);
            const on = value[t.id] !== false && !blocked;
            return (
              <label
                key={t.id}
                className={`flex cursor-pointer items-start gap-3 rounded-[10px] px-2.5 py-2 transition-colors hover:bg-[var(--bui-hover)] ${child ? "ml-4" : ""} ${blocked ? "opacity-40" : ""}`}
              >
                <input
                  type="checkbox"
                  role="switch"
                  checked={on}
                  disabled={blocked}
                  onChange={(e) => set(t.id, e.target.checked)}
                  className="mt-1 size-4 shrink-0 accent-[var(--bui-accent)]"
                />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-[var(--bui-ink)]">{t.label}</span>
                  <span className="block text-[12px] leading-snug text-[var(--bui-ink-3)]">{t.help}</span>
                </span>
              </label>
            );
          })}
          {thinking ? <ThinkingControl /> : null}
        </div>
      ) : null}
    </div>
  );
}
