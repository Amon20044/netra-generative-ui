import { createDrawingAgent, parseModuleOverrides, type AgentModules } from 'netra-engine/agent';

/**
 * The app's drawing agent. One instance per isolate: it owns the event log (every answer's events are persisted before they are sent, so a
 * run can be resumed or replayed), the tool gateway (research goes through it) and the module switches.
 *
 * Defaults are the full pipeline. A visitor may only switch modules OFF for their own requests (the app default is already "everything on",
 * so an override can lower cost and latency, never raise them). Custom narration, tools or a durable log plug in here (see technical-doc.md).
 */
export const agent = createDrawingAgent({
  modules: 'full',
  // Cloudflare Workers end a request's work when the client leaves: a disconnect cancels the run (and its model spend).
  detached: false,
  approvalTimeoutMs: 120_000,
});

/** Which module switches a visitor's request may set. Narration and events stay app-controlled. */
const VISITOR_MODULES = ['director', 'research', 'swarm', 'build3d', 'visualGuarantee', 'repair', 'tools', 'design'] as const;

/** Untrusted `body.agent` to switches. Only known booleans and bounded counts; anything else is dropped. */
export function visitorModules(raw: unknown): AgentModules | undefined {
  const modules = parseModuleOverrides(raw, [...VISITOR_MODULES]);
  const repair = modules?.repair;
  if (repair && typeof repair === 'object') {
    if (repair.geometry !== undefined) repair.geometry = Math.min(2, repair.geometry);
    if (repair.maxModelRepairs !== undefined) repair.maxModelRepairs = Math.min(2, repair.maxModelRepairs);
  }
  return modules;
}
