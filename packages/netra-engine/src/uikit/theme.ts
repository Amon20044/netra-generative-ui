import type { ArtifactTheme } from "../types/artifact.js";

/**
 * One theme object for everything. The same {@link ArtifactTheme} you pass to artifact frames themes inline Netra UI too:
 * `themeVars(theme)` turns it into the CSS variables the kit reads. With no theme at all the kit follows the page's
 * `color-scheme` (light or dark) on its own, so it always matches the site it sits in; there is nothing to switch.
 */
export function themeVars(theme: ArtifactTheme = {}): Record<string, string> {
  const out: Record<string, string> = {};
  const safe = (v: unknown): v is string => typeof v === "string" && v.trim() !== "" && v.length < 300 && !/[;{}<>]|url\(|expression|@import/i.test(v);
  const set = (k: string, v: unknown) => { if (safe(v)) out[k] = v.trim(); };
  if (theme.colorScheme === "light" || theme.colorScheme === "dark") out["color-scheme"] = theme.colorScheme;
  set("--nx-bg", theme.background);
  set("--nx-fg", theme.foreground);
  set("--nx-primary", theme.primary);
  set("--nx-info", theme.accent);
  set("--nx-muted", theme.muted);
  set("--nx-border", theme.border);
  set("--nx-surface", theme.surface);
  set("--nx-font", theme.fontFamily);
  (Array.isArray(theme.palette) ? theme.palette : []).slice(0, 8).forEach((c, i) => set(`--palette-${i + 1}`, c));
  for (const [k, v] of Object.entries(theme.tokens ?? {}).slice(0, 32)) {
    if (!/^--[a-z][\w-]{0,40}$/i.test(k)) continue;
    set(k, v);
    // Status colours given as --good / --warn / --bad / --info also drive the kit's tones.
    const tone = /^--(good|success|warn|warning|bad|danger|critical|info)$/i.exec(k)?.[1]?.toLowerCase();
    if (tone) set(`--nx-${tone === "success" ? "good" : tone === "warning" ? "warn" : tone === "danger" || tone === "critical" ? "bad" : tone}`, v);
  }
  return out;
}

/** The same variables as a CSS declaration list, for a `<style>` rule or a `style` attribute. */
export function themeCss(theme: ArtifactTheme = {}, selector?: string): string {
  const body = Object.entries(themeVars(theme)).map(([k, v]) => `${k}:${v}`).join(";");
  return selector ? `${selector}{${body}}` : body;
}

/** Netra's own palette, dark and light. Use one as is, or spread it and change what you need. */
export const NETRA_THEMES: { dark: ArtifactTheme; light: ArtifactTheme } = {
  dark: {
    colorScheme: "dark", background: "#0b0b0c", foreground: "#f1f0ee", primary: "#e7754a", accent: "#6aa5e8",
    muted: "#a3a2a0", border: "rgba(255,255,255,0.10)", surface: "#151516",
    fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    palette: ["#e7754a", "#6aa5e8", "#82d7ca", "#e8b04b", "#b48ee0", "#5fb7b0"],
    tokens: { "--good": "#82d7ca", "--warn": "#e8b04b", "--bad": "#f07167" },
  },
  light: {
    colorScheme: "light", background: "#ffffff", foreground: "#18181b", primary: "#d4572a", accent: "#2f74c8",
    muted: "#6b6b72", border: "rgba(0,0,0,0.10)", surface: "#fafaf9",
    fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    palette: ["#d4572a", "#2f74c8", "#1c9a73", "#b7791f", "#8b5cc4", "#2f8f88"],
    tokens: { "--good": "#1c9a73", "--warn": "#b7791f", "--bad": "#d64545" },
  },
};
