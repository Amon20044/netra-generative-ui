import { LUCIDE_NODES, LUCIDE_TAGS } from "./data/lucide-all.js";
import { LEGACY_ICON_ALIASES, SUBJECT_ICON_ALIASES } from "./aliases.js";
import { registerIconSet } from "./registry.js";

export { LUCIDE_NODES, LUCIDE_TAGS };

/**
 * Upgrade the `lucide` set from the ~280-icon core to all 2,000+ Lucide icons
 * (~600KB). Call once at startup, in the browser and/or on the server.
 */
export function registerLucideAll(): void {
  registerIconSet("lucide", { nodes: LUCIDE_NODES, tags: LUCIDE_TAGS, aliases: { ...SUBJECT_ICON_ALIASES, ...LEGACY_ICON_ALIASES } }, { default: true });
}

export * from "./index.js";
