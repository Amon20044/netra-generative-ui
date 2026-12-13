export {
  registerIconSet,
  setDefaultIconSet,
  listIconSets,
  listIcons,
  normalizeIconName,
  resolveIcon,
  renderIcon,
  renderIconSvg,
  resolveIcons,
  buildIconCatalog,
  type IconSet,
  type ResolvedIcon,
  type RenderIconOptions,
} from "./registry.js";
export { LEGACY_ICON_ALIASES } from "./aliases.js";
export { registerIcons, iconSetFromSvgs, prepareSvgIcon, type CustomIcon, type RegisterIconsOptions, type RegisterIconsResult } from "./custom.js";
