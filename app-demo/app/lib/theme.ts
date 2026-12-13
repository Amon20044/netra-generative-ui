import type { ArtifactTheme } from "netra-engine/client";

export type AccentName = "blue" | "violet" | "pink" | "red" | "orange" | "green" | "graphite";
export type SiteMode = "light" | "dark";

export const ACCENT_SWATCHES: Array<{ id: AccentName; label: string; color: string }> = [
  { id: "blue", label: "Blue", color: "#155dfc" },
  { id: "violet", label: "Violet", color: "#7f22fe" },
  { id: "pink", label: "Pink", color: "#e60076" },
  { id: "red", label: "Red", color: "#e7000b" },
  { id: "orange", label: "Orange", color: "#d45222" },
  { id: "green", label: "Green", color: "#008236" },
  { id: "graphite", label: "Graphite", color: "#404040" },
];

/**
 * BoardUI-aligned site themes (light and dark), kept in step with app/styles/boardui.css.
 * Passing the active theme to ArtifactCard guarantees matching color-scheme so iframes stay 100% transparent.
 */
export const BOARD_THEMES: Record<SiteMode, ArtifactTheme> = {
  light: {
    colorScheme: "light",
    background: "#ffffff",
    foreground: "#171717",
    primary: "#155dfc",
    accent: "#14b8a6",
    muted: "#666666",
    border: "#ebebeb",
    surface: "#f7f7f7",
    radius: "14px",
    fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    palette: ["#155dfc", "#14b8a6", "#84cc16", "#ec4899", "#8b5cf6", "#0ea5e9"],
    tokens: { "--good": "#18794e", "--warn": "#a35200", "--bad": "#c9252d", "--raised": "#ffffff" },
    notes:
      "BoardUI light canvas (#ffffff). Soft neutral shells (#f7f7f7) with crisp white panels (#ffffff), 1px hairlines (#ebebeb), whisper contact shadows and 14-20px radii. High-contrast ink (#171717) with muted grey secondary text (#666666). Electric blue (#155dfc) leads primary actions and main series, followed by teal, lime, pink and violet for categories. No clutter, big tabular numbers, pill status badges, clean Inter typography.",
  },
  dark: {
    colorScheme: "dark",
    background: "#121212",
    foreground: "#f2f2f2",
    primary: "#3392ff",
    accent: "#2dd4bf",
    muted: "#9a9a9a",
    border: "rgba(255,255,255,0.10)",
    surface: "#1a1a1a",
    radius: "14px",
    fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
    palette: ["#3392ff", "#2dd4bf", "#a3e635", "#f472b6", "#a78bfa", "#38bdf8"],
    tokens: { "--good": "#3dd68c", "--warn": "#ffc53d", "--bad": "#ff6369", "--raised": "#242424" },
    notes:
      "BoardUI dark canvas (#121212). Layered shells (#1a1a1a) and panels (#242424) with subtle 1px hairlines (rgba(255,255,255,0.10)) and soft inner top rims. Crisp off-white ink (#f2f2f2) with neutral grey secondary text (#9a9a9a). Bright blue (#3392ff) leads primary actions and main series, followed by teal, lime, pink and violet. Tabular numbers, pill status chips, clean Inter typography.",
  },
};

/** Legacy consumers use the same tokens as the site and the chat. */
export const CHAT_THEMES = BOARD_THEMES;
export const SITE_THEME: ArtifactTheme = BOARD_THEMES.light;
