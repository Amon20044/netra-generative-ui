import type {
  ArtifactStyleProfile,
  ArtifactTheme,
} from "../types/artifact.js";

/** A named, ready-to-use look: creative brief (profile) + concrete tokens (theme). */
export interface StylePreset {
  id: string;
  label: string;
  description: string;
  /** Two or three CSS colours for rendering a swatch in a picker. */
  swatch: [string, string, string];
  styleProfile: ArtifactStyleProfile;
  theme: ArtifactTheme;
}

const SANS =
  'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
const MONO =
  'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';

/**
 * Built-in presets. Frozen so a shared import can never be mutated by a host.
 * Add your own with {@link defineStylePreset}.
 */
export const STYLE_PRESETS = Object.freeze({
  neutral: {
    id: "neutral",
    label: "Neutral",
    description: "A calm dark canvas with crafted, widget-like visuals.",
    swatch: ["#212121", "#d97757", "#6a9bcc"],
    styleProfile: { aesthetic: "minimal", mood: "calm", density: "comfortable", radius: "xl", colorScheme: "dark", visualComplexity: "simple" },
    theme: { colorScheme: "dark", background: "#212121", foreground: "#ececec", primary: "#d97757", accent: "#6a9bcc", muted: "rgba(236,236,236,0.6)", border: "rgba(255,255,255,0.10)", surface: "#2a2a2a", radius: "12px", fontFamily: SANS, notes: "A calm dark canvas with crafted, widget-like visuals: tiles on #2a2a2a with hairlines and 20-28px radii, near-white text, coral for the hero and the primary action (it may fill one tonal tile), muted blue as the second series, soft gradient fills under chart lines, big numbers with small muted labels, pill buttons. No glass, no heavy shadows." },
  },
  aurora: {
    id: "aurora",
    label: "Aurora",
    description: "Dark, glassy, indigo to fuchsia glow.",
    swatch: ["#0b0b12", "#a855f7", "#ec4899"],
    styleProfile: { aesthetic: "glass", mood: "premium", density: "comfortable", radius: "2xl", colorScheme: "dark", visualComplexity: "rich" },
    theme: { colorScheme: "dark", background: "#0b0b12", foreground: "#f4f4f8", primary: "#a855f7", accent: "#ec4899", muted: "rgba(244,244,248,0.58)", border: "rgba(255,255,255,0.10)", surface: "rgba(255,255,255,0.06)", radius: "18px", fontFamily: SANS, notes: "Near-black canvas, soft aurora gradients, hairline borders, gentle depth." },
  },
  midnight: {
    id: "midnight",
    label: "Midnight",
    description: "Deep navy with electric cyan.",
    swatch: ["#070b16", "#22d3ee", "#6366f1"],
    styleProfile: { aesthetic: "startup", mood: "technical", density: "comfortable", radius: "xl", colorScheme: "dark", visualComplexity: "balanced" },
    theme: { colorScheme: "dark", background: "#070b16", foreground: "#e6edf7", primary: "#22d3ee", accent: "#6366f1", muted: "rgba(230,237,247,0.6)", border: "rgba(148,163,184,0.18)", surface: "rgba(148,163,184,0.08)", radius: "14px", fontFamily: SANS, notes: "Calm navy base, cyan as the single sharp accent, crisp data-forward layout." },
  },
  paper: {
    id: "paper",
    label: "Paper",
    description: "Warm, light, editorial serif.",
    swatch: ["#faf7f2", "#1f1a17", "#c2410c"],
    styleProfile: { aesthetic: "editorial", mood: "calm", density: "spacious", radius: "md", font: "serif", colorScheme: "light", visualComplexity: "simple" },
    theme: { colorScheme: "light", background: "#faf7f2", foreground: "#1f1a17", primary: "#c2410c", accent: "#9a3412", muted: "rgba(31,26,23,0.62)", border: "rgba(31,26,23,0.14)", surface: "rgba(31,26,23,0.04)", radius: "8px", fontFamily: SERIF, notes: "Warm paper, ink-black type, generous whitespace, one burnt-orange accent. Magazine rhythm." },
  },
  graphite: {
    id: "graphite",
    label: "Graphite",
    description: "Neutral, minimal, enterprise-grade.",
    swatch: ["#111113", "#e5e7eb", "#3b82f6"],
    styleProfile: { aesthetic: "enterprise", mood: "calm", density: "compact", radius: "md", colorScheme: "dark", visualComplexity: "simple" },
    theme: { colorScheme: "dark", background: "#111113", foreground: "#ececef", primary: "#3b82f6", accent: "#60a5fa", muted: "rgba(236,236,239,0.58)", border: "rgba(255,255,255,0.09)", surface: "rgba(255,255,255,0.04)", radius: "10px", fontFamily: SANS, notes: "Quiet neutral greys, restrained blue accent, dense but legible, no gradients or glow." },
  },
  terminal: {
    id: "terminal",
    label: "Terminal",
    description: "Monospace, phosphor green on black.",
    swatch: ["#050805", "#4ade80", "#a3e635"],
    styleProfile: { aesthetic: "developer", mood: "technical", density: "compact", radius: "sm", font: "mono", colorScheme: "dark", visualComplexity: "balanced" },
    theme: { colorScheme: "dark", background: "#050805", foreground: "#d1fae5", primary: "#4ade80", accent: "#a3e635", muted: "rgba(209,250,229,0.55)", border: "rgba(74,222,128,0.22)", surface: "rgba(74,222,128,0.05)", radius: "4px", fontFamily: MONO, notes: "CRT-inspired: monospace everywhere, green phosphor accents, thin borders, subtle scanline restraint." },
  },
  sunrise: {
    id: "sunrise",
    label: "Sunrise",
    description: "Light, friendly, warm gradients.",
    swatch: ["#fff7ed", "#f97316", "#ec4899"],
    styleProfile: { aesthetic: "playful", mood: "friendly", density: "comfortable", radius: "3xl", font: "rounded", colorScheme: "light", visualComplexity: "rich" },
    theme: { colorScheme: "light", background: "#fff7ed", foreground: "#2a1608", primary: "#f97316", accent: "#ec4899", muted: "rgba(42,22,8,0.62)", border: "rgba(42,22,8,0.12)", surface: "rgba(255,255,255,0.75)", radius: "24px", fontFamily: SANS, notes: "Sunny cream base, orange-to-pink gradients, big friendly radii, upbeat and approachable." },
  },
  luxe: {
    id: "luxe",
    label: "Luxe",
    description: "Black and gold, refined.",
    swatch: ["#0a0907", "#d4af37", "#f5e7b4"],
    styleProfile: { aesthetic: "luxury", mood: "premium", density: "spacious", radius: "sm", font: "serif", colorScheme: "dark", visualComplexity: "balanced" },
    theme: { colorScheme: "dark", background: "#0a0907", foreground: "#f6efe0", primary: "#d4af37", accent: "#f5e7b4", muted: "rgba(246,239,224,0.6)", border: "rgba(212,175,55,0.28)", surface: "rgba(212,175,55,0.06)", radius: "4px", fontFamily: SERIF, notes: "Warm black, champagne gold hairlines, elegant serif display type, restrained and expensive." },
  },
  brutal: {
    id: "brutal",
    label: "Brutal",
    description: "Stark, hard borders, zero radius.",
    swatch: ["#ffffff", "#000000", "#ff3b30"],
    styleProfile: { aesthetic: "minimal", mood: "bold", density: "comfortable", radius: "sm", font: "mono", colorScheme: "light", visualComplexity: "simple" },
    theme: { colorScheme: "light", background: "#ffffff", foreground: "#000000", primary: "#000000", accent: "#ff3b30", muted: "rgba(0,0,0,0.65)", border: "#000000", surface: "#ffffff", radius: "0px", fontFamily: MONO, notes: "Neo-brutalist: pure white and black, 2px solid black borders, hard offset shadows, one loud red accent. No blur, no gradients." },
  },
} satisfies Record<string, StylePreset>);

export type StylePresetId = keyof typeof STYLE_PRESETS;

/** Ids of the built-in presets, in display order. */
export const STYLE_PRESET_IDS = Object.freeze(
  Object.keys(STYLE_PRESETS),
) as readonly StylePresetId[];

export const DEFAULT_STYLE_PRESET: StylePresetId = "neutral";

export function isStylePresetId(value: unknown): value is StylePresetId {
  return typeof value === "string" && Object.hasOwn(STYLE_PRESETS, value);
}

/** Look up a built-in preset. Returns `undefined` for unknown ids. */
export function getStylePreset(id: unknown): StylePreset | undefined {
  return isStylePresetId(id) ? STYLE_PRESETS[id] : undefined;
}

/** All built-in presets, in display order (for pickers). */
export function listStylePresets(): StylePreset[] {
  return STYLE_PRESET_IDS.map((id) => STYLE_PRESETS[id]);
}

/** Identity helper that type-checks a custom preset. */
export function defineStylePreset<T extends StylePreset>(preset: T): T {
  return preset;
}

export interface ResolveStyleInput {
  /** A built-in id or a custom preset object. */
  preset?: StylePresetId | StylePreset | string;
  /** Overrides applied on top of the preset's profile. */
  styleProfile?: ArtifactStyleProfile;
  /** Overrides applied on top of the preset's theme. Notes are concatenated. */
  theme?: ArtifactTheme;
}

export interface ResolvedStyle {
  styleProfile?: ArtifactStyleProfile;
  theme?: ArtifactTheme;
  preset?: StylePreset;
}

/**
 * Merge a preset with explicit overrides. Explicit `styleProfile` / `theme`
 * fields always win, so a host can pick "paper" and still force its own brand
 * colour. Unknown preset ids are ignored rather than thrown.
 */
export function resolveStyle(input: ResolveStyleInput): ResolvedStyle {
  const preset =
    typeof input.preset === "object" && input.preset
      ? input.preset
      : getStylePreset(input.preset);
  if (!preset) {
    return { styleProfile: input.styleProfile, theme: input.theme };
  }
  const styleProfile = { ...preset.styleProfile, ...input.styleProfile };
  const theme: ArtifactTheme = { ...preset.theme, ...input.theme };
  if (preset.theme.notes && input.theme?.notes) {
    theme.notes = `${preset.theme.notes} ${input.theme.notes}`;
  }
  return { styleProfile, theme, preset };
}
