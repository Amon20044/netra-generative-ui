"use client";

import { useEffect, useState } from "react";
import { formatDuration, type FriendlyError } from "../lib/connection";
import { OutOfFuel } from "./OutOfFuel";

interface ErrorBannerProps {
  error: FriendlyError;
  onRetry?: () => void;
  onAddKey?: () => void;
}

/**
 * Beautiful UI alert banner for request failures with live rate-limit countdown.
 */
export function ErrorBanner(props: ErrorBannerProps) {
  if (props.error.kind === "fuel") return <OutOfFuel retryAfterSec={props.error.retryAfterSec} onRetry={props.onRetry} onAddKey={props.onAddKey} />;
  return <Banner {...props} />;
}

function Banner({ error, onRetry, onAddKey }: ErrorBannerProps) {
  const [left, setLeft] = useState(error.retryAfterSec ?? 0);
  useEffect(() => {
    setLeft(error.retryAfterSec ?? 0); // eslint-disable-line react-hooks/set-state-in-effect
    if (!error.retryAfterSec) return;
    const end = Date.now() + error.retryAfterSec * 1000;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) window.clearInterval(timer);
    }, 500);
    return () => window.clearInterval(timer);
  }, [error]);

  const waiting = left > 0;
  return (
    <div
      role="alert"
      className="my-3 rounded-[14px] border border-[var(--bui-red)]/30 bg-[var(--bui-red-tint)] p-4 text-[13.5px] text-[var(--bui-ink)]"
    >
      <p className="font-semibold text-[var(--bui-red)]">{error.title}</p>
      <p className="mt-1 leading-relaxed text-[var(--bui-ink-2)]">{error.message}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {error.canRetry && onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            disabled={waiting}
            className="h-8 rounded-[9px] bg-[var(--bui-ink)] px-3.5 text-[12.5px] font-medium text-[var(--bui-page)] transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {waiting ? `Try again in ${formatDuration(left)}` : "Try again"}
          </button>
        ) : null}
        {error.needsKey && onAddKey ? (
          <button
            type="button"
            onClick={onAddKey}
            className="h-8 rounded-[9px] bg-[var(--bui-surface)] px-3.5 text-[12.5px] font-medium text-[var(--bui-ink)] transition-colors hover:bg-[var(--bui-hover)]"
            style={{ boxShadow: "var(--bui-shadow-btn)" }}
          >
            Add your own key
          </button>
        ) : null}
      </div>
    </div>
  );
}
