"use client";

import * as React from "react";
import { MOTION_MAX, MOTION_MIN, setMotionSettings, useMotionSettings } from "./motion.js";

const PRESETS: Array<[string, number]> = [["Slow", 0.5], ["Normal", 1], ["Fast", 1.5]];

export interface MotionControlProps {
  className?: string;
  /** Show the speed slider inline instead of inside a popover. */
  inline?: boolean;
}

/**
 * Animation speed and reduced motion for every artifact on the page, in one small control.
 * It uses the host's CSS variables (`--nx-fg`, `--nx-border`, `--nx-surface`, `--nx-primary`) when present and `currentColor` otherwise, so it matches the product.
 */
export function MotionControl({ className, inline = false }: MotionControlProps): React.ReactElement {
  const { speed, reduce } = useMotionSettings();
  const [open, setOpen] = React.useState(false);
  const ref = React.useRef<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const border = "1px solid var(--nx-border, color-mix(in srgb, currentColor 18%, transparent))";
  const panel = (
    <div role="group" aria-label="Animation settings" style={{ display: "grid", gap: 12, minWidth: 240, padding: 14, fontSize: 13 }}>
      <label style={{ display: "grid", gap: 6 }}>
        <span style={{ display: "flex", justifyContent: "space-between" }}>
          <span>Animation speed</span>
          <strong style={{ fontVariantNumeric: "tabular-nums" }}>{reduce ? "off" : `${speed.toFixed(2).replace(/0$/, "")}×`}</strong>
        </span>
        <input
          type="range"
          min={MOTION_MIN}
          max={MOTION_MAX}
          step={0.05}
          value={speed}
          disabled={reduce}
          aria-label="Animation speed"
          onChange={(e) => setMotionSettings({ speed: Number(e.target.value) })}
          style={{ width: "100%", accentColor: "var(--nx-primary, currentColor)" }}
        />
      </label>
      <div style={{ display: "flex", gap: 6 }}>
        {PRESETS.map(([label, v]) => (
          <button
            key={label}
            type="button"
            aria-pressed={!reduce && Math.abs(speed - v) < 0.01}
            disabled={reduce}
            onClick={() => setMotionSettings({ speed: v })}
            style={{ flex: 1, padding: "6px 8px", borderRadius: 8, border, background: !reduce && Math.abs(speed - v) < 0.01 ? "var(--nx-surface, color-mix(in srgb, currentColor 10%, transparent))" : "transparent", color: "inherit", font: "inherit", cursor: reduce ? "not-allowed" : "pointer", opacity: reduce ? 0.5 : 1 }}
          >
            {label}
          </button>
        ))}
      </div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
        <input type="checkbox" checked={reduce} onChange={(e) => setMotionSettings({ reduce: e.target.checked })} style={{ accentColor: "var(--nx-primary, currentColor)" }} />
        <span>Reduce motion (stops decorative animation)</span>
      </label>
    </div>
  );

  if (inline) return <div className={className}>{panel}</div>;
  return (
    <div ref={ref} className={className} style={{ position: "relative", display: "inline-block" }}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Animation settings, speed ${reduce ? "off" : speed.toFixed(2) + "x"}`}
        onClick={() => setOpen((v) => !v)}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 10px", borderRadius: 999, border, background: "transparent", color: "inherit", font: "inherit", fontSize: 13, cursor: "pointer" }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        {reduce ? "Motion off" : `${speed.toFixed(2).replace(/0$/, "").replace(/\.$/, "")}×`}
      </button>
      {open && (
        <div role="dialog" aria-label="Animation settings" style={{ position: "absolute", right: 0, top: "calc(100% + 8px)", zIndex: 60, borderRadius: 12, border, background: "var(--nx-bg, Canvas)", color: "var(--nx-fg, CanvasText)" }}>
          {panel}
        </div>
      )}
    </div>
  );
}
