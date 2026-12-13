"use client";

import { useEffect, useState } from "react";
import { NetraLogo } from "./NetraLogo";

const PHRASES = ["Reading your question", "Choosing how to show it", "Planning the answer", "Building the response"];

/**
 * Beautiful UI 3x3 pixel-grid thinking loader with shimmer label and live elapsed timer.
 */
export function ThinkingLoader() {
  const [idx, setIdx] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const phraseId = window.setInterval(() => setIdx((i) => Math.min(PHRASES.length - 1, i + 1)), 1800);
    const clockId = window.setInterval(() => setElapsedMs(Date.now() - start), 200);
    return () => {
      window.clearInterval(phraseId);
      window.clearInterval(clockId);
    };
  }, []);

  const secs = (elapsedMs / 1000).toFixed(1);

  return (
    <div className="lov-msg flex items-start gap-2.5 py-2.5 sm:gap-3.5 sm:py-3.5" aria-live="polite">
      <div className="mt-0.5 hidden shrink-0 sm:block">
        <NetraLogo size={26} title="" />
      </div>
      <div className="flex min-h-[28px] items-center gap-2.5 text-[13.5px]">
        <span className="bui-pixel-grid" aria-hidden>
          <i /><i /><i />
          <i /><i /><i />
          <i /><i /><i />
        </span>
        <span key={idx} className="bui-shimmer font-medium tracking-[-0.005em]">
          {PHRASES[idx]}...
        </span>
        {elapsedMs >= 400 ? (
          <span className="tabular-nums text-[12px] text-[var(--bui-ink-3)]">{secs}s</span>
        ) : null}
      </div>
    </div>
  );
}
