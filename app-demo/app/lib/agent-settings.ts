/**
 * The visitor's module switches (Repair, Research, ...). Stored on this device and sent with each message as `agent`; the server accepts only
 * known switches (app/lib/agent.ts) and model repairs are opt-in for new visitors.
 * The ids match `MODULE_TOGGLES` in netra-engine/client.
 */
export type AgentPrefs = Record<string, boolean>;

const KEY = 'netra.agent.v1';

export const DEFAULT_AGENT_PREFS: AgentPrefs = { design: true, build3d: true, repair: true, 'repair.model': false, 'repair.geometry': false, research: true, director: true, visualGuarantee: true };

export function loadAgentPrefs(): AgentPrefs {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const out = { ...DEFAULT_AGENT_PREFS };
    for (const id of Object.keys(out)) if (typeof parsed[id] === 'boolean') out[id] = parsed[id] as boolean;
    return out;
  } catch {
    return { ...DEFAULT_AGENT_PREFS };
  }
}

export function saveAgentPrefs(prefs: AgentPrefs): void {
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode: the choice lasts for this tab */ }
}

/** The request body's `agent` field: only what is switched off. */
export function agentBody(p: AgentPrefs): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  if (!p.repair) out.repair = false;
  else {
    const repair: Record<string, unknown> = {};
    if (!p['repair.model']) repair.model = false;
    if (!p['repair.geometry']) repair.geometry = 0;
    if (Object.keys(repair).length) out.repair = repair;
  }
  if (!p.design) out.design = { enabled: false };
  if (!p.build3d) out.build3d = { enabled: false };
  if (!p.research) out.research = { enabled: false };
  if (!p.director) out.director = { model: false };
  if (!p.visualGuarantee) out.visualGuarantee = { enabled: false };
  return Object.keys(out).length ? out : undefined;
}
