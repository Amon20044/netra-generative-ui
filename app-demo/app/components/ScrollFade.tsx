"use client";

import { useEffect, useRef, type HTMLAttributes, type ReactNode } from "react";

/**
 * A horizontal scroller for wide content (tables, code, figures). The content scrolls inside this box, never the page,
 * and the edge that still has more to show fades out a little so people can tell there is more. Styles: .nx-scroll in globals.css.
 */
export function ScrollFade({ children, className = "", ...rest }: HTMLAttributes<HTMLDivElement> & { children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = el.scrollWidth - el.clientWidth;
      el.toggleAttribute("data-fade-start", max > 1 && el.scrollLeft > 1);
      el.toggleAttribute("data-fade-end", max > 1 && el.scrollLeft < max - 1);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    el.addEventListener("scroll", schedule, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    ro?.observe(el);
    if (el.firstElementChild) ro?.observe(el.firstElementChild);
    return () => { el.removeEventListener("scroll", schedule); ro?.disconnect(); if (frame) cancelAnimationFrame(frame); };
  }, []);
  return (
    <div ref={ref} className={`nx-scroll ${className}`} {...rest}>
      {children}
    </div>
  );
}
