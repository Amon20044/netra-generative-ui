import { generateText } from 'ai';
import { isCustomProvider, languageModel, providerOptionsFor, safeBaseURL, DEFAULT_MODEL, DEFAULT_PROVIDER } from '../../lib/providers';
import { sharedStatus } from '../../lib/access';
import { readJsonLimited } from '../../lib/http';
import { sha256Hex } from '../../lib/rate-limit';

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: Request) {
  try {
    const body = await readJsonLimited(req, 8000) as Record<string, unknown>;
    const provider = String(body?.provider || DEFAULT_PROVIDER);
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey) {
      // No key to test: say whether the free shared model is what they will use.
      const shared = await sharedStatus();
      return provider === DEFAULT_PROVIDER && shared.enabled
        ? Response.json({ success: true, shared: true, model: shared.model }, { headers: NO_STORE })
        : Response.json({ error: 'Enter an API key.' }, { status: 400, headers: NO_STORE });
    }
    const session = (await sha256Hex(req.headers.get('X-Session-Id') || crypto.randomUUID())).slice(0, 32);
    const modelId = String(body.modelId || DEFAULT_MODEL);
    const baseURL = isCustomProvider(provider) && typeof body.baseURL === 'string' ? body.baseURL.slice(0, 300) : undefined;
    if (isCustomProvider(provider)) {
      try { safeBaseURL(baseURL ?? ''); } catch (error) { return Response.json({ error: error instanceof Error ? error.message : 'Check the endpoint URL.' }, { status: 400, headers: NO_STORE }); }
    }
    const model = languageModel(provider, apiKey, modelId, session, baseURL ? { baseURL } : {});
    const result = await generateText({ model, providerOptions: providerOptionsFor(provider, modelId), prompt: 'Reply with OK to confirm this connection for Netra, a UI coding assistant.', maxOutputTokens: 100, maxRetries: 0, abortSignal: AbortSignal.any([req.signal, AbortSignal.timeout(30000)]) });
    if (!result.text.trim()) return Response.json({ error: 'The model returned an empty response.' }, { status: 502, headers: NO_STORE });
    return Response.json({ success: true }, { headers: NO_STORE });
  } catch {
    return Response.json({ error: 'Connection failed. Check the key, model ID, account allowance, and provider availability.' }, { status: 400, headers: NO_STORE });
  }
}
