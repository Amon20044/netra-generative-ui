/** Only apply to the illustration that continues out of frame. Never fade its controls or labels. */
export type EdgeDirection = "x" | "y" | "left" | "right" | "top" | "bottom";
export type EdgeFade = EdgeDirection | { direction: EdgeDirection; size?: number; opacity?: number; blur?: number };

export const EDGE_FADE_CSS = `
:where(.nx-edge){position:relative;display:block;isolation:isolate;opacity:var(--nx-fade-opacity,1);--nx-start:var(--nx-fade-size,22%);--nx-end:var(--nx-fade-size,22%);--nx-dir:90deg}
.nx-edge:is([data-edge=y],[data-edge=top],[data-edge=bottom]){--nx-dir:180deg}
.nx-edge:is([data-edge=left],[data-edge=top]){--nx-end:0%}
.nx-edge:is([data-edge=right],[data-edge=bottom]){--nx-start:0%}
@supports (mask-image:linear-gradient(black,transparent)) or (-webkit-mask-image:linear-gradient(black,transparent)){
.nx-edge{--nx-mask:linear-gradient(var(--nx-dir),transparent,#000 var(--nx-start),#000 calc(100% - var(--nx-end)),transparent);-webkit-mask-image:var(--nx-mask);mask-image:var(--nx-mask)}
.nx-edge::after{content:"";position:absolute;inset:0;pointer-events:none;z-index:1;--nx-soft:linear-gradient(var(--nx-dir),#000,transparent var(--nx-start),transparent calc(100% - var(--nx-end)),#000);-webkit-mask-image:var(--nx-soft);mask-image:var(--nx-soft);-webkit-backdrop-filter:blur(var(--nx-fade-blur,1.5px));backdrop-filter:blur(var(--nx-fade-blur,1.5px))}
}
`;

/** The markup is supplied by the renderer. Never interpolate model-supplied styles. */
export function fadeIllustration(markup: string, value: unknown): string {
  if (!value || !markup) return markup;
  const config = (typeof value === "object" ? value : { direction: value }) as Partial<EdgeFade & object>;
  const dir = config.direction;
  if (typeof dir !== "string" || !["x", "y", "left", "right", "top", "bottom"].includes(dir)) return markup;
  const limit = (v: unknown, max: number, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : fallback;
  const size = limit(config.size, 45, 22);
  if (!size) return markup;
  return `<span class="nx-edge" data-edge="${dir}" style="--nx-fade-size:${size}%;--nx-fade-blur:${limit(config.blur, 6, 1.5)}px;--nx-fade-opacity:${limit(config.opacity, 1, 1)}">${markup}</span>`;
}
