"use client";

import { useEffect, useState } from "react";

/** Seconds left until `end`, ticking once a second; 0 when unknown or past. */
export function useCountdown(seconds?: number): number {
  const [left, setLeft] = useState(seconds ?? 0);
  useEffect(() => {
    setLeft(seconds ?? 0); // eslint-disable-line react-hooks/set-state-in-effect
    if (!seconds) return;
    const end = Date.now() + seconds * 1000;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [seconds]);
  return left;
}

/** "23:05" under an hour, "2 h 05 min" above. */
function clock(sec: number): string {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : `${m}:${String(s).padStart(2, "0")}`;
}

/** A fuel gauge reading empty. The needle trembles at E (still under reduced motion). */
function Gauge({ refilled }: { refilled: boolean }) {
  return (
    <svg className="fuel-gauge" viewBox="0 0 120 72" aria-hidden="true" data-refilled={refilled || undefined}>
      <path d="M14 64a46 46 0 0 1 92 0" fill="none" stroke="var(--bui-line-strong)" strokeWidth="7" strokeLinecap="round" />
      <path d="M14 64a46 46 0 0 1 9.3-27.7" fill="none" stroke="var(--bui-red)" strokeWidth="7" strokeLinecap="round" />
      {[-40, 0, 40].map((a) => (
        <line key={a} x1="60" y1="24" x2="60" y2="29" stroke="var(--bui-ink-3)" strokeWidth="2" strokeLinecap="round" transform={`rotate(${a} 60 64)`} />
      ))}
      <text x="23" y="62" textAnchor="middle" className="fuel-gauge-mark">E</text>
      <text x="97" y="62" textAnchor="middle" className="fuel-gauge-mark">F</text>
      <g className="fuel-needle">
        <line x1="60" y1="64" x2="60" y2="27" stroke="var(--bui-ink)" strokeWidth="3" strokeLinecap="round" />
      </g>
      <circle cx="60" cy="64" r="6" fill="var(--bui-ink)" />
      <circle cx="60" cy="64" r="2.4" fill="var(--bui-surface)" />
    </svg>
  );
}

interface OutOfFuelProps {
  /** Seconds until the shared plan resets. */
  retryAfterSec?: number;
  onRetry?: () => void;
  onAddKey?: () => void;
}

/**
 * Shown when Netra's shared plan and every free fallback model are used up. Honest about why (one person's ₹900 plan), clear about
 * when it comes back (a live countdown) and how to keep going now (bring your own key).
 */
export function OutOfFuel({ retryAfterSec, onRetry, onAddKey }: OutOfFuelProps) {
  const left = useCountdown(retryAfterSec);
  const back = left === 0;
  return (
    <section role="alert" className="fuel-card" aria-labelledby="fuel-title">
      <div className="fuel-head">
        <Gauge refilled={back} />
        <div className="min-w-0">
          <p className="fuel-eyebrow">{back ? "Refuelled" : "Out of fuel"}</p>
          <h3 id="fuel-title" className="fuel-title">{back ? "Netra is back. Try again." : "Netra ran out of fuel 🥲"}</h3>
          {!back ? (
            <p className="fuel-clock" aria-live="off">
              Back in <b>{clock(left)}</b>
            </p>
          ) : null}
        </div>
      </div>

      <p className="fuel-body">
        Netra runs on one ₹900 plan that I pay for myself. You all used up this round of it, and my wallet has politely
        declined a bigger plan. I asked the free models to cover for me, but they are out too.
      </p>
      <p className="fuel-body">
        Can&apos;t wait? Bring your own key for unlimited answers. Sorry about this 🙏
      </p>

      <div className="fuel-actions">
        {onAddKey ? (
          <button type="button" onClick={onAddKey} className="fuel-btn fuel-btn-primary">
            Add your own key
          </button>
        ) : null}
        {onRetry ? (
          <button type="button" onClick={onRetry} disabled={!back} className="fuel-btn">
            {back ? "Try again" : `Try again in ${clock(left)}`}
          </button>
        ) : null}
      </div>

      <p className="fuel-story">
        One person, one laptop, one ₹900 plan. If this goes well, Netra will run in production on several providers and you
        will never see this note again. Thank you for being early ❤️
      </p>
    </section>
  );
}

/** A quiet line under an answer that a free model wrote while the plan was resting. */
export function FallbackNote({ resetAt }: { resetAt?: number }) {
  const left = useCountdown(resetAt ? Math.max(0, Math.ceil((resetAt - Date.now()) / 1000)) : undefined);
  const minutes = Math.ceil(left / 60);
  return (
    <p className="fuel-note">
      <span className="fuel-note-dot" aria-hidden="true" />
      Netra&apos;s DeepSeek plan is resting, so a free model wrote this answer
      {minutes > 0 ? <>. DeepSeek is back in {minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`}.</> : "."}
    </p>
  );
}
