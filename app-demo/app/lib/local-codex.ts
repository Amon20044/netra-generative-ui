import { createOpenAI } from '@ai-sdk/openai';

/**
 * Local development models on your own subscription, through a bridge on this machine:
 *   NETRA_LOCAL_BRIDGE=claude → scripts/claude-bridge.mjs (Claude Code CLI sign-in), default claude-sonnet-5-5
 *   otherwise                 → openai-api-server-via-codex (Codex sign-in),      default gpt-6.3-astra
 * Opt-in only (NETRA_LOCAL_CODEX=1 in development). Never use an endpoint, key, or model supplied by a visitor.
 */
export function codexEnabled() {
  return process.env.NODE_ENV === 'development' && process.env.NETRA_LOCAL_CODEX === '1';
}

export type LocalBridge = 'claude' | 'codex';
export function localBridge(): LocalBridge {
  return process.env.NETRA_LOCAL_BRIDGE === 'claude' ? 'claude' : 'codex';
}
/** Shown in the UI next to the model id. */
export function localBridgeName() {
  return localBridge() === 'claude' ? 'Claude' : 'Codex';
}

export function localRequest(req: Request) {
  const host = '127.0.0.1:3210';
  return codexEnabled() && req.headers.get('host') === host
    && req.headers.get('origin') === 'http://' + host
    && req.headers.get('content-type')?.split(';')[0].trim() === 'application/json';
}

export function codexModelId() {
  return localBridge() === 'claude'
    ? process.env.NETRA_CLAUDE_MODEL || 'claude-sonnet-5-5'
    : process.env.NETRA_CODEX_MODEL || 'gpt-6.3-astra';
}

function bridgeURL() {
  if (localBridge() === 'codex') return 'http://127.0.0.1:18080/v1';
  const port = Number(process.env.CLAUDE_BRIDGE_PORT || 18081);
  return `http://127.0.0.1:${Number.isInteger(port) && port > 1023 && port < 65536 ? port : 18081}/v1`;
}

export function localModel() {
  if (!codexEnabled()) throw new Error('Local models are disabled.');
  return createOpenAI({
    baseURL: bridgeURL(),
    apiKey: 'local-only', // SDK requires a string. Each bridge manages its own sign-in.
    fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }),
  }).chat(codexModelId());
}
