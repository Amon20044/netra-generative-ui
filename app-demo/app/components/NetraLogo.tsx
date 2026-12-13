import type { CSSProperties } from "react";

/**
 * The Netra mark: an eye whose iris holds a four-point star. One path, filled
 * with currentColor and cut with evenodd, so the iris ring and star read as
 * holes. The same path is used by app/icon.svg, public/Netra*.svg and the
 * favicons, so change it in all of them together.
 */
export const NETRA_MARK_PATH =
  "M2 32C21 9.5 43 9.5 62 32C43 54.5 21 54.5 2 32Z" +
  "M19.9 32a12.1 12.1 0 1 0 24.2 0a12.1 12.1 0 1 0-24.2 0Z" +
  "M32 19.9A12.1 12.1 0 0 0 44.1 32A12.1 12.1 0 0 0 32 44.1A12.1 12.1 0 0 0 19.9 32A12.1 12.1 0 0 0 32 19.9Z";

interface NetraLogoProps {
  size?: number;
  className?: string;
  /** Kept for older call sites; the flat mark has no shadow. */
  glow?: boolean;
  /** Override the brand blue, for surfaces that are always dark or light. */
  color?: string;
  /** Accessible name. Pass an empty string when text beside it already says Netra. */
  title?: string;
}

/** Single colour, brand blue that follows the light or dark theme (`--brand-mark`). */
export function NetraLogo({ size = 36, className, color, title = "Netra" }: NetraLogoProps) {
  const style: CSSProperties = { color: color ?? "var(--brand-mark, #155dfc)", flexShrink: 0 };
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      style={style}
      role={title ? "img" : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <path d={NETRA_MARK_PATH} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
