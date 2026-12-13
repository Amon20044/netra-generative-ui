"use client";

import { listStylePresets } from "netra-engine/client";

interface StylePickerProps {
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  /** Smaller, single scrolling row for use above the chat composer. */
  compact?: boolean;
}

const PRESETS = listStylePresets();

/** Pick a look for generated UI. "Auto" lets the model design freely. */
export function StylePicker({ value, onChange, disabled, compact }: StylePickerProps) {
  const options = [{ id: "", label: "Auto", description: "The model chooses a look that fits", swatch: ["#f4f4f8", "#a855f7", "#ec4899"] as const }, ...PRESETS];
  return (
    <div
      role="radiogroup"
      aria-label="Style of the generated UI"
      className={`flex gap-2 ${compact ? "overflow-x-auto pb-1 [scrollbar-width:none]" : "flex-wrap justify-center"}`}
    >
      {options.map((o) => {
        const active = value === o.id;
        return (
          <button
            key={o.id || "auto"}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            title={o.description}
            onClick={() => onChange(o.id)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium  transition-all disabled:opacity-50 ${
              active ? "border-white/45 bg-white/12 text-white" : "border-white/10 bg-white/[0.04] text-white/60 hover:border-white/25 hover:text-white"
            }`}
          >
            <span
              aria-hidden="true"
              className="size-3.5 rounded-full ring-1 ring-white/25"
              style={{ background: `conic-gradient(${o.swatch[0]} 0 33.3%, ${o.swatch[1]} 0 66.6%, ${o.swatch[2]} 0)` }}
            />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
