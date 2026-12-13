/**
 * Bring-your-own-key, on this device only. Several provider keys can be saved; one configuration is active at a time (the active one
 * is what requests use, stored under the existing provider key so older code keeps working). Keys never leave the browser except with
 * the visitor's own requests to /api/*, and are never stored on Netra's servers.
 */
import type { ProviderConfig } from './sessions';

const KEYRING = 'netra.keyring.v1';

export interface SavedKey extends ProviderConfig { id: string; label?: string; addedAt: number; testedAt?: number; ok?: boolean }

export function loadKeyring(): SavedKey[] {
  if (typeof window === 'undefined') return [];
  try {
    const list = JSON.parse(localStorage.getItem(KEYRING) || '[]') as SavedKey[];
    return Array.isArray(list) ? list.filter((k) => k && typeof k.apiKey === 'string' && k.apiKey && typeof k.provider === 'string') : [];
  } catch { return []; }
}

export function saveKeyring(list: SavedKey[]): void {
  try { localStorage.setItem(KEYRING, JSON.stringify(list.slice(0, 24))); } catch { /* storage unavailable */ }
}

/** Adds or updates a key (same provider + key + endpoint is the same entry). Returns the new list and the entry. */
export function upsertKey(list: SavedKey[], config: ProviderConfig & { label?: string; id?: string; ok?: boolean }): { list: SavedKey[]; key: SavedKey } {
  const same = list.find((k) => k.id === config.id) ?? list.find((k) => k.provider === config.provider && k.apiKey === config.apiKey && (k.baseURL ?? '') === (config.baseURL ?? ''));
  const key: SavedKey = { ...(same ?? {}), ...config, id: same?.id ?? `k_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, addedAt: same?.addedAt ?? Date.now(), ...(config.ok !== undefined ? { ok: config.ok, testedAt: Date.now() } : {}) };
  return { list: [key, ...list.filter((k) => k.id !== key.id)], key };
}

export const maskKey = (key: string) => (key.length <= 8 ? '••••' : `${key.slice(0, 3)}…${key.slice(-4)}`);

/** Popular model ids per provider for the model field's suggestions (any id the key can use is accepted). */
export const MODEL_SUGGESTIONS: Record<string, string[]> = {
  anthropic: ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'],
  openai: ['gpt-5.5', 'gpt-5.5-mini'],
  google: ['gemini-3.8-flash', 'gemini-3.8-pro'],
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  openrouter: ['deepseek/deepseek-v4.1-flash', 'anthropic/claude-sonnet-5-5', 'openai/gpt-5.5'],
  groq: ['llama-3.3-70b-versatile'],
};
