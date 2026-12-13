"use client";

import * as React from "react";

/** How fast things move, for every artifact on the page. Speed scales animations, 3D scenes and games; `reduce` collapses decorative motion. */
export interface MotionSettings {
  /** 0.25 (slow) to 2 (fast). 1 = as designed. */
  speed: number;
  /** Reduce motion: CSS animation collapses, 3D stops auto-motion. Defaults to the OS preference. */
  reduce: boolean;
}

const KEY = "netra:motion";
export const MOTION_MIN = 0.25;
export const MOTION_MAX = 2;

const clampSpeed = (n: unknown): number => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(MOTION_MAX, Math.max(MOTION_MIN, v)) : 1;
};

function load(): MotionSettings {
  let reduce = false;
  try {
    reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    /* no matchMedia */
  }
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (raw) {
      const o = JSON.parse(raw) as Partial<MotionSettings>;
      return { speed: clampSpeed(o.speed), reduce: typeof o.reduce === "boolean" ? o.reduce : reduce };
    }
  } catch {
    /* private mode, blocked storage, bad JSON */
  }
  return { speed: 1, reduce };
}

let current: MotionSettings | null = null;
const listeners = new Set<() => void>();

export function getMotionSettings(): MotionSettings {
  return (current ??= load());
}

export function setMotionSettings(patch: Partial<MotionSettings>): MotionSettings {
  const base = getMotionSettings();
  current = { speed: patch.speed === undefined ? base.speed : clampSpeed(patch.speed), reduce: patch.reduce === undefined ? base.reduce : !!patch.reduce };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* settings still apply for this visit */
  }
  listeners.forEach((l) => l());
  return current;
}

export function subscribeMotion(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const SERVER: MotionSettings = { speed: 1, reduce: false };

/** The current motion settings, live. */
export function useMotionSettings(): MotionSettings {
  return React.useSyncExternalStore(subscribeMotion, getMotionSettings, () => SERVER);
}

/** Post the settings to a frame (the frame's control runtime applies them). */
export function postMotion(frame: HTMLIFrameElement | null | undefined, settings: MotionSettings = getMotionSettings()): void {
  try {
    frame?.contentWindow?.postMessage({ nxMotion: settings }, "*");
  } catch {
    /* frame gone */
  }
}
