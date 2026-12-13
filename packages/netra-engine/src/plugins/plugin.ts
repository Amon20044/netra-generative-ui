import { registerIconSet, type IconSet } from "../icons/registry.js";
import { BUILTIN_TEMPLATES, builtinSources } from "../templates/builtins.js";

/**
 * A plugin is plain data that extends every layer at once: extra components,
 * icon sets, CSS primitives and prompt rules. Nothing needs forking.
 *
 *   const brand = definePlugin({
 *     name: "acme",
 *     css: ":where(.acme-hero){background:linear-gradient(...)}",
 *     templates: { "acme-pricing": "<div class=...>{{#each plans}}...{{/each}}</div>" },
 *     templateDocs: { "acme-pricing": '{"plans":[{"name","price"}]}: our pricing table' },
 *     iconSets: { acme: { nodes: { logo: "<path d=.../>" } } },
 *     prompt: "Always use our tone: calm, precise.",
 *   });
 */
export interface NetraPlugin {
  /** Unique, kebab-case. Registering the same name twice replaces it. */
  name: string;
  description?: string;
  /** Extra rules appended to the flow prompt. Keep short. */
  prompt?: string;
  /** Components (NTL source) available to every `use="id"` block. */
  templates?: Record<string, string>;
  /** One-line docs per template shown to the model: `'<json shape>: <when to use>'`. */
  templateDocs?: Record<string, string>;
  /** Icon libraries by set name. Reference them as `[set:icon-name]`. */
  iconSets?: Record<string, IconSet>;
  /** CSS injected into every visual (use `:where()` to stay zero-specificity). */
  css?: string;
}

export function definePlugin(plugin: NetraPlugin): NetraPlugin {
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(plugin.name)) throw new Error(`Invalid plugin name "${plugin.name}"`);
  return Object.freeze({ ...plugin });
}

const registered = new Map<string, NetraPlugin>();

/**
 * Register a plugin for this process: icon sets and CSS become global, and its
 * templates are known to the client. Plugins passed per request (`plugins` on the server options) are NOT registered:
 * they apply to that request only, so one tenant's icons, CSS and templates never reach another's.
 */
export function registerPlugin(plugin: NetraPlugin): void {
  registered.set(plugin.name, plugin);
  for (const [name, set] of Object.entries(plugin.iconSets ?? {})) registerIconSet(name, set);
}

export function unregisterPlugin(name: string): void {
  registered.delete(name);
}

export function listPlugins(): NetraPlugin[] {
  return [...registered.values()];
}

/** Everything a set of plugins contributes, merged in order (later wins). */
export function mergePlugins(plugins: NetraPlugin[] = []): {
  templates: Record<string, string>;
  docs: string[];
  prompt: string;
  css: string;
  iconSets: Record<string, IconSet>;
} {
  const templates: Record<string, string> = {};
  const iconSets: Record<string, IconSet> = {};
  const docs: string[] = [];
  const prompts: string[] = [];
  const css: string[] = [];
  for (const p of plugins) {
    Object.assign(templates, p.templates ?? {});
    for (const [id, doc] of Object.entries(p.templateDocs ?? {})) docs.push(`- ${id} ${doc}`);
    if (p.prompt) prompts.push(p.prompt.trim());
    if (p.css) css.push(p.css);
    Object.assign(iconSets, p.iconSets ?? {});
  }
  return { templates, docs, prompt: prompts.join("\n"), css: css.join("\n"), iconSets };
}

/** CSS of all registered plugins, for the iframe. */
export function getPluginCss(): string {
  return mergePlugins([...registered.values()]).css;
}

/** Every component the client can render without the model: built-ins + plugins. */
export function getClientTemplates(): Record<string, string> {
  return { ...builtinSources(), ...mergePlugins([...registered.values()]).templates };
}

export { BUILTIN_TEMPLATES };
