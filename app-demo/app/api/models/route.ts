import { isCustomProvider, safeBaseURL, USER_AGENT } from '../../lib/providers';
import { readJsonLimited } from '../../lib/http';

const NO_STORE = { 'Cache-Control': 'no-store' };

/** Where each provider lists its models, and how it wants the key. The visitor's own endpoint goes through the same https/no-private-host check as chat. */
function listing(provider: string, apiKey: string, baseURL?: string): { url: string; headers: Record<string, string> } {
  const bearer = { Authorization: `Bearer ${apiKey}` };
  const anthropic = { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' };
  switch (provider) {
    case 'openai': return { url: 'https://api.openai.com/v1/models', headers: bearer };
    case 'anthropic': return { url: 'https://api.anthropic.com/v1/models?limit=100', headers: anthropic };
    case 'google': return { url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', headers: { 'x-goog-api-key': apiKey } };
    case 'deepseek': return { url: 'https://api.deepseek.com/models', headers: bearer };
    case 'groq': return { url: 'https://api.groq.com/openai/v1/models', headers: bearer };
    case 'openrouter': return { url: 'https://openrouter.ai/api/v1/models', headers: bearer };
    case 'custom': return { url: `${safeBaseURL(baseURL ?? '')}/models`, headers: bearer };
    case 'custom-anthropic': return { url: `${safeBaseURL(baseURL ?? '')}/models?limit=100`, headers: { ...anthropic, ...bearer } };
    default: throw new Error('This provider has no model list.');
  }
}

export async function POST(req: Request) {
  try {
    const body = await readJsonLimited(req, 4000) as Record<string, unknown>;
    const provider = String(body?.provider || '');
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey) return Response.json({ error: 'Add your API key first.' }, { status: 400, headers: NO_STORE });
    const baseURL = isCustomProvider(provider) && typeof body.baseURL === 'string' ? body.baseURL.slice(0, 300) : undefined;
    const { url, headers } = listing(provider, apiKey, baseURL);
    const res = await fetch(url, { headers: { ...headers, 'user-agent': USER_AGENT, accept: 'application/json' }, redirect: 'error', signal: AbortSignal.any([req.signal, AbortSignal.timeout(10_000)]) });
    if (!res.ok) return Response.json({ error: res.status === 401 || res.status === 403 ? 'The provider rejected this key.' : 'This provider did not return a model list. Type a model ID instead.' }, { status: 400, headers: NO_STORE });
    const json = await res.json() as { data?: { id?: string }[]; models?: { name?: string; supportedGenerationMethods?: string[] }[] };
    const ids = [
      ...(json.data ?? []).map((m) => m.id),
      // Google lists "models/gemini-…" and includes embedding-only models.
      ...(json.models ?? []).filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent')).map((m) => m.name?.replace(/^models\//, '')),
    ].filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 150);
    return Response.json({ models: [...new Set(ids)].sort((a, b) => a.localeCompare(b)).slice(0, 500) }, { headers: NO_STORE });
  } catch (error) {
    const message = error instanceof Error && /endpoint|https|URL|private|key|list/i.test(error.message) ? error.message : 'Could not load the model list. Type a model ID instead.';
    return Response.json({ error: message }, { status: 400, headers: NO_STORE });
  }
}
