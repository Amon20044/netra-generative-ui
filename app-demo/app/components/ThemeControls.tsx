"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ACCENT_SWATCHES, BOARD_THEMES, type AccentName, type SiteMode } from "../lib/theme";
import type { ArtifactTheme } from "netra-engine/client";

const THEME_EVENT = "netra-board-theme-change";

function readMode(): SiteMode {
  if (typeof document === "undefined") return "light";
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function readAccent(): AccentName {
  if (typeof document === "undefined") return "blue";
  const a = document.documentElement.dataset.accent as AccentName | undefined;
  return ACCENT_SWATCHES.some((s) => s.id === a) ? (a as AccentName) : "blue";
}

function subscribeTheme(cb: () => void) {
  window.addEventListener(THEME_EVENT, cb);
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-accent"] });
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    mo.disconnect();
  };
}
const emptySub = () => () => {};

/** Reactive hook subscribed to the document's BoardUI light/dark class and data-accent attribute. */
export function useBoardTheme() {
  const mode = useSyncExternalStore<SiteMode>(subscribeTheme, readMode, () => "light");
  const accent = useSyncExternalStore<AccentName>(subscribeTheme, readAccent, () => "blue");
  const mounted = useSyncExternalStore(emptySub, () => true, () => false);

  const setModeWithTransition = useCallback((next: SiteMode, origin?: { x: number; y: number }) => {
    const root = document.documentElement;
    const apply = () => {
      root.classList.toggle("dark", next === "dark");
      root.style.colorScheme = next;
      try { localStorage.setItem("netra:theme", next); } catch { /* ignore storage errors */ }
      window.dispatchEvent(new Event(THEME_EVENT));
    };

    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
    if (!origin || reduce || typeof doc.startViewTransition !== "function") {
      apply();
      return;
    }

    const r = Math.hypot(
      Math.max(origin.x, window.innerWidth - origin.x),
      Math.max(origin.y, window.innerHeight - origin.y),
    );
    root.classList.add("theme-transitioning");
    const vt = doc.startViewTransition(apply);
    vt.ready
      .then(() => {
        document.documentElement.animate(
          { clipPath: [`circle(0px at ${origin.x}px ${origin.y}px)`, `circle(${r}px at ${origin.x}px ${origin.y}px)`] },
          { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" },
        );
      })
      .catch(() => undefined);
    vt.finished.finally(() => root.classList.remove("theme-transitioning"));
  }, []);

  const toggleMode = useCallback(
    (e?: React.MouseEvent<HTMLElement>) => {
      const next: SiteMode = readMode() === "dark" ? "light" : "dark";
      const rect = e?.currentTarget.getBoundingClientRect();
      const origin = rect ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 } : undefined;
      setModeWithTransition(next, origin);
    },
    [setModeWithTransition],
  );

  const setAccent = useCallback((next: AccentName) => {
    const root = document.documentElement;
    root.dataset.accent = next;
    try { localStorage.setItem("netra:accent", next); } catch { /* ignore storage errors */ }
    window.dispatchEvent(new Event(THEME_EVENT));
  }, []);

  const artifactTheme: ArtifactTheme = useMemo(() => {
    const base = BOARD_THEMES[mode];
    const sw = ACCENT_SWATCHES.find((s) => s.id === accent);
    const primary = mode === "dark" ? base.primary : sw?.color ?? base.primary;
    return { ...base, primary };
  }, [mode, accent]);

  return { mode, accent, mounted, toggleMode, setMode: setModeWithTransition, setAccent, artifactTheme };
}

/** BoardUI segmented Light / Dark pill toggle with crisp icons. */
export function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { mode, mounted, setMode } = useBoardTheme();
  const pick = (next: SiteMode, e: React.MouseEvent<HTMLButtonElement>) => {
    if (next === mode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setMode(next, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  };

  return (
    <div
      role="group"
      aria-label="Color theme"
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: 3,
        borderRadius: 9999,
        background: "var(--well)",
        boxShadow: "var(--inset-well)",
        gap: 2,
      }}
    >
      <button
        type="button"
        onClick={(e) => pick("light", e)}
        aria-pressed={mounted ? mode === "light" : true}
        aria-label="Light mode"
        title="Light mode"
        style={{
          display: "grid",
          placeItems: "center",
          width: compact ? 28 : 30,
          height: compact ? 28 : 30,
          borderRadius: 9999,
          border: 0,
          cursor: "pointer",
          background: (!mounted || mode === "light") ? "var(--panel)" : "transparent",
          color: (!mounted || mode === "light") ? "var(--fg)" : "var(--fg-muted)",
          boxShadow: (!mounted || mode === "light") ? "var(--shadow-thumb)" : "none",
          transition: "background 150ms ease, color 150ms ease, box-shadow 150ms ease",
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      </button>
      <button
        type="button"
        onClick={(e) => pick("dark", e)}
        aria-pressed={mounted ? mode === "dark" : false}
        aria-label="Dark mode"
        title="Dark mode"
        style={{
          display: "grid",
          placeItems: "center",
          width: compact ? 28 : 30,
          height: compact ? 28 : 30,
          borderRadius: 9999,
          border: 0,
          cursor: "pointer",
          background: mounted && mode === "dark" ? "var(--panel)" : "transparent",
          color: mounted && mode === "dark" ? "var(--fg)" : "var(--fg-muted)",
          boxShadow: mounted && mode === "dark" ? "var(--shadow-thumb)" : "none",
          transition: "background 150ms ease, color 150ms ease, box-shadow 150ms ease",
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      </button>
    </div>
  );
}

/**
 * Corner accent palette: one small button in the bottom-right corner that opens a swatch palette right above it.
 * Picking a swatch re-tints the page and every NetraUi block live; Escape or a click outside closes it.
 */
export function AccentDock() {
  const { accent, setAccent, mounted } = useBoardTheme();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const current = ACCENT_SWATCHES.find((sw) => sw.id === accent) ?? ACCENT_SWATCHES[0]!;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: PointerEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onDown); };
  }, [open]);

  return (
    <div ref={root} className="board-palette" data-open={open || undefined}>
      <div id="accent-palette" className="board-palette-card" role="dialog" aria-label="Accent colour" hidden={!open}>
        <div className="board-palette-head">
          <span>Accent</span>
          <small>{mounted ? current.label : ""}</small>
        </div>
        <div role="radiogroup" aria-label="Accent colour" className="board-palette-grid">
          {ACCENT_SWATCHES.map((sw) => (
            <button
              key={sw.id}
              type="button"
              role="radio"
              aria-checked={mounted && accent === sw.id}
              className="board-swatch"
              style={{ "--c": sw.color } as React.CSSProperties}
              onClick={() => setAccent(sw.id)}
            >
              <span className="board-swatch-chip" aria-hidden>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              </span>
              <span className="board-swatch-name">{sw.label}</span>
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        className="board-palette-trigger"
        aria-expanded={open}
        aria-controls="accent-palette"
        aria-label="Accent colour"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="board-palette-dot" style={{ "--c": mounted ? current.color : "var(--accent-solid-from)" } as React.CSSProperties} aria-hidden />
        <span>Accent</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="board-palette-caret"><path d="m18 15-6-6-6 6" /></svg>
      </button>
    </div>
  );
}


interface SearchItem {
  id: string;
  label: string;
  group: string;
  hint: string;
  href: string;
}

const SEARCH_ITEMS: SearchItem[] = [
  { id: "chat", label: "Try Netra Chat", group: "App", hint: "Open the live generative UI workspace", href: "/demo" },
  { id: "ui", label: "Component Catalogue", group: "App", hint: "Browse all predefined layouts and blocks", href: "/ui" },
  { id: "docs", label: "Documentation", group: "Docs", hint: "Quick start, agent setup, React and streaming", href: "/docs" },
  { id: "docs-agent", label: "AI Agent-Driven Setup", group: "Docs", hint: "Let Claude Code, Codex or Cursor wire Netra", href: "/docs/coding-agents" },
  { id: "docs-react", label: "Custom React & shadcn/ui", group: "Docs", hint: "Register your own components in the catalogue", href: "/docs/ui-react" },
  { id: "sec-deltas", label: "Streaming Deltas & React", group: "On this page", hint: "Live tuple delta patches into custom React", href: "/#deltas" },
  { id: "sec-components", label: "Interactive Components", group: "On this page", hint: "Charts, tables, flowcharts, forms and guides", href: "/#components" },
  { id: "sec-streaming", label: "Progressive Streaming", group: "On this page", hint: "Watch partial model output render live", href: "/#streaming" },
  { id: "sec-three", label: "3D Model Builder", group: "On this page", hint: "Interactive bicycle built part by part", href: "/#three" },
  { id: "sec-dev", label: "Developer Setup", group: "On this page", hint: "Copy prompt for coding agents or wire manually", href: "/#developers" },
  { id: "sec-faq", label: "Questions & FAQ", group: "On this page", hint: "Models, safety, visual check and license", href: "/#faq" },
];

/** BoardUI Quick Search ⌘K command modal. */
export function CommandSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return <CommandSearchDialog onClose={onClose} />;
}

function CommandSearchDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = q
      ? SEARCH_ITEMS.filter((item) => `${item.label} ${item.hint} ${item.group}`.toLowerCase().includes(q))
      : SEARCH_ITEMS;
    if (q.length >= 2) {
      return [
        ...base,
        {
          id: "ask-live",
          label: `Ask Netra: "${query.trim()}"`,
          group: "Live chat",
          hint: "Open in /demo and generate an interface",
          href: `/demo?q=${encodeURIComponent(query.trim())}`,
        },
      ];
    }
    return base;
  }, [query]);

  const safeSelected = Math.min(selected, Math.max(0, filtered.length - 1));

  const go = useCallback(
    (href: string) => {
      onClose();
      if (href.startsWith("/#") && typeof window !== "undefined" && window.location.pathname === "/") {
        const target = document.querySelector(href.slice(1));
        if (target) {
          target.scrollIntoView({ behavior: "smooth" });
          return;
        }
      }
      router.push(href);
    },
    [onClose, router],
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick search"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        background: "var(--overlay)",
        backdropFilter: "blur(6px)",
        display: "grid",
        placeItems: "start center",
        padding: "min(12vh, 96px) 16px 24px",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(560px, 100%)",
          borderRadius: 20,
          background: "var(--panel)",
          border: "1px solid var(--border)",
          boxShadow: "var(--shadow-float)",
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderBottom: "1px solid var(--border)" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--fg-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSelected((s) => (s + 1) % Math.max(1, filtered.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setSelected((s) => (s - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length));
              } else if (e.key === "Enter" && filtered[safeSelected]) {
                e.preventDefault();
                go(filtered[safeSelected]!.href);
              }
            }}
            placeholder="Search pages, components, or type a question..."
            style={{
              flex: 1,
              border: 0,
              outline: "none",
              background: "transparent",
              color: "var(--fg)",
              fontSize: 14.5,
              lineHeight: 1.4,
            }}
          />
          <kbd className="board-kbd">Esc</kbd>
        </div>

        <div style={{ maxHeight: 360, overflowY: "auto", padding: 8 }}>
          {filtered.length === 0 ? (
            <p style={{ margin: 0, padding: "24px 16px", textAlign: "center", fontSize: 13.5, color: "var(--fg-muted)" }}>
              No matches. Keep typing to ask Netra directly.
            </p>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelected(idx)}
                onClick={() => go(item.href)}
                style={{
                  width: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "10px 12px",
                  borderRadius: 12,
                  border: 0,
                  cursor: "pointer",
                  textAlign: "left",
                  background: idx === safeSelected ? "var(--fill-selected)" : "transparent",
                  color: "var(--fg)",
                  transition: "background 120ms ease",
                }}
              >
                <span style={{ display: "grid", gap: 2, minWidth: 0 }}>
                  <span style={{ fontSize: 14, fontWeight: 550 }}>{item.label}</span>
                  <span style={{ fontSize: 12.5, color: "var(--fg-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.hint}</span>
                </span>
                <span className="board-chip board-chip-neutral" style={{ flexShrink: 0 }}>{item.group}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
