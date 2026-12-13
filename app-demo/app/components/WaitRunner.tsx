"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./WaitRunner.module.css";

const recordKey = "netra.ridge.best";
const stripes = ["      o    ", "    oooo    aa", "   oaooa   aaa", "  aaaaaaaaaaba", "aaaaaaaaaaaaaa", " aaaaaaaaaaa ", "   aawwwwa   "];
type Phase = "ready" | "playing" | "over";

/** A tiny stegosaur on a rolling ridge. Input starts the clock, so reading a reply never costs a point. */
export function WaitRunner() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const jump = useRef<() => void>(() => {});
  const [phase, setPhase] = useState<Phase>("ready");
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);

  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    let high = 0;
    try { high = Number(localStorage.getItem(recordKey)) || 0; } catch { /* Private browsing. */ }
    let w = 0, last = 0, elapsed = 0, distance = 0, y = 0, vy = 0, points = 0, frame = 0;
    let rock = 0, height = 18, visible = false, running = false;
    let accent = "", ink = "", bg = "";
    const ground = 88;
    const draw = () => {
      ctx.clearRect(0, 0, w, 108);
      ctx.strokeStyle = accent;
      ctx.globalAlpha = .17;
      for (let x = -distance * .17 % 190; x < w + 50; x += 190) {
        ctx.beginPath(); ctx.moveTo(x - 55, ground); ctx.lineTo(x, 47); ctx.lineTo(x+30, 66);
        ctx.lineTo(x+78, 33); ctx.lineTo(x+135, ground); ctx.stroke();
        ctx.fillStyle = accent; ctx.fillRect(x+29, 22, 18, 2); ctx.fillRect(x+36, 19, 6, 3);
      }
      ctx.globalAlpha = .28;
      ctx.fillStyle = ink;
      ctx.fillRect(0, ground, w, 1);
      for(let x = -(distance % 43); x < w; x += 43) {
        ctx.fillRect(x, 95, 8, 1); ctx.fillRect(x+19, 100, 3, 1);
      }
      ctx.globalAlpha = 1;
      ctx.fillRect(rock, ground-height+5, 15, height-5);
      ctx.fillRect(rock+3, ground-height, 8, height);
      ctx.fillStyle = bg; ctx.fillRect(rock+4, ground-height+5, 2, 4);
      const top = Math.round(ground - y - 27);
      stripes.forEach((row, i) => {
        for (let j = 0; j < row.length; j++) {
          const pixel = row[j];
          if(pixel === " ") continue;
          ctx.fillStyle = pixel === "o" ? "#f49b35" : pixel === "a" ? accent : pixel === "b" ? ink : bg;
          ctx.fillRect(29+j*3, top+i*3, 3, 3);
        }
      });
      const step = y > 0 ? 3 : Math.floor(elapsed * 13) % 2 ? 4 : 0;
      ctx.fillStyle = accent;
      ctx.fillRect(41, top+20, 6, 7-step); ctx.fillRect(56, top+20, 6, 3+step);
    };
    const resize = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const width = Math.max(1, el.clientWidth);
      if (!running) rock = width * .76;
      else if (rock > 70 && w > 70) rock = 70 + (rock-70) * (width-70)/(w-70);
      w = width;
      el.width = Math.round(w*dpr); el.height = Math.round(108*dpr);
      ctx.setTransform(dpr,0,0,dpr,0,0);
      const css = getComputedStyle(el);
      accent = css.color; ink = css.borderTopColor; bg = css.backgroundColor;
      draw();
    };
    const run = (now: number) => {
      const dt = last ? Math.min(.035, (now - last) / 1000) : 0;
      last = now; elapsed += dt;
      const dx = (Math.min(350, w * .52) + Math.min(110, elapsed * 3)) * dt;
      distance += dx; rock -= dx;
      vy -= 960 * dt; y = Math.max(0, y + vy * dt);
      if (!y) vy = 0;
      if (rock < 67 && rock + 14 > 38 && y < height - 2) {
        running = false;
        setPhase("over");
        if (points > high) {
          high = points; setBest(high);
          try { localStorage.setItem(recordKey, String(high)); } catch { /* Session only. */ }
        }
      } else if (rock < -16) {
        rock = w + Math.random() * 72;
        height = 13 + Math.round(Math.random() * 12);
      }
      draw();
      if (!running) return;
      const next = Math.floor(distance / 18);
      if (next !== points) setScore(points = next);
      frame = requestAnimationFrame(run);
    };
    jump.current = () => {
      if (!running) {
        points = distance = elapsed = last = y = 0; rock = w; running = true;
        setScore(0); setPhase("playing"); frame = requestAnimationFrame(run);
      }
      if (!y) vy = 328;
    };
    const onKey = (e: KeyboardEvent) => {
      if (!visible || e.defaultPrevented || e.key !== "ArrowUp" || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const target = e.target as HTMLElement;
      if (target.isContentEditable || target.closest('input,select,dialog,[role="menu"],[role="listbox"]') ||
          (target instanceof HTMLTextAreaElement && (target.value || !target.closest(".bui-composer-shell")))) return;
      e.preventDefault(); jump.current();
    };
    const check = () => {
      cancelAnimationFrame(frame); last = 0;
      if (visible && !document.hidden && running) frame = requestAnimationFrame(run);
    };
    const observe = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; check(); });
    const ro = new ResizeObserver(resize);
    const theme = new MutationObserver(resize);
    const initial = requestAnimationFrame(() => setBest(high));
    resize(); ro.observe(el); observe.observe(el);
    theme.observe(document.documentElement,{attributes:true,attributeFilter:["data-accent","class"]});
    document.addEventListener("visibilitychange",check);
    window.addEventListener("keydown",onKey);
    return () => {
      cancelAnimationFrame(initial); cancelAnimationFrame(frame); ro.disconnect(); observe.disconnect(); theme.disconnect();
      document.removeEventListener("visibilitychange",check);
      window.removeEventListener("keydown",onKey);
    };
  }, []);
  return <button type="button" className={styles.runner} onClick={() => jump.current()} aria-label="Ridge Run. Tap or press Up Arrow to jump">
    <span className={styles.header}><strong>Ridge Run</strong><span aria-live="polite">{phase === "over" ? "Try again" : phase === "ready" ? "Tap or press ↑ to play" : "↑ Jump"}</span>
      <span className={styles.score}>Score {score} <span>Best {best}</span></span>
    </span>
    <canvas ref={canvas} aria-hidden="true" />
  </button>;
}
