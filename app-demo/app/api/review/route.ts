import { canSeeImages, reviewModelFor } from '../../lib/models';
import { generateText } from 'ai';
import { createReviewResponse } from 'netra-engine/server';
import type { GenerateTextOptions } from 'netra-engine/server';
import { languageModel, modelCallSettings } from '../../lib/providers';
import { rateLimitHeaders, resolveAccess, type Access } from '../../lib/access';
import { readJsonLimited } from '../../lib/http';

export const dynamic = 'force-dynamic';

type VercelLanguageModel = Parameters<typeof generateText>[0]['model'];

/**
 * The visual review loop's repair step: the browser renders a visual, finds problems a person would notice and posts them here; this returns a
 * corrected version. Counted against its own, separate allowance so reviews never use up chat generations.
 */
export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await readJsonLimited(req, 4_000_000) /* pictures of up to two versions */;
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'Invalid request.' }, { status: 400 });
  }
  const resolved = await resolveAccess(req, { review: true });
  if (resolved instanceof Response) return resolved;
  const access: Access = resolved;

  // Pictures go to a model that can see. A visitor's text-only Go model keeps writing the answers; a vision model on the same key reviews them.
  const visual = Boolean(body && typeof body === 'object' && ('polish' in body || 'judge' in body));
  const asked = (visual ? body : {}) as { polish?: { refused?: unknown }; critic?: unknown };
  const refused = Math.max(0, Math.min(12, Math.round(Number(asked.polish?.refused) || 0)));
  const see = (role: 'critic' | 'judge') => (visual ? reviewModelFor(access.modelId, access.provider, role, { refused, ...(typeof asked.critic === 'string' ? { critic: asked.critic } : {}) }) : access.modelId);
  const callWith = (role: 'critic' | 'judge') => async ({ system, prompt, temperature, abortSignal, images }: GenerateTextOptions) => {
    const id = see(role);
    const model = languageModel(access.provider, access.apiKey, id, access.sessionId, access.baseURL ? { baseURL: access.baseURL } : {}) as VercelLanguageModel;
    const pics = images?.length && canSeeImages(id, { provider: access.provider }) ? images.map((d) => /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(d)).filter((m): m is RegExpExecArray => !!m) : [];
    // A comparison without pictures would be a guess: no verdict, and the loop falls back to measurements.
    if (role === 'judge' && !pics.length) return '';
    const result = await generateText({
      maxRetries: 0,
      ...modelCallSettings(access.provider, id, temperature),
      model,
      system,
      ...(pics.length ? { messages: [{ role: 'user' as const, content: [{ type: 'text' as const, text: prompt }, ...pics.map((m) => ({ type: 'image' as const, image: m[2]!, mediaType: m[1]! }))] }] } : { prompt }),
      ...(access.shared ? { maxOutputTokens: role === 'judge' ? 2_000 : 24_000 } : {}),
      abortSignal: abortSignal ? AbortSignal.any([req.signal, abortSignal]) : req.signal,
    });
    return result.text;
  };
  try {
    languageModel(access.provider, access.apiKey, see('critic'), access.sessionId, access.baseURL ? { baseURL: access.baseURL } : {});
  } catch (error) {
    await access.release();
    return Response.json({ error: error instanceof Error ? error.message : 'Invalid model settings.' }, { status: 400 });
  }

  const response = await createReviewResponse(body, {
    sanitize: { allowForms: true, allowScripts: true, allowInlineStyles: true, allowStyleTags: true, allowSvg: true, allowExternalFonts: true, allowVideoEmbeds: false, allowModuleImports: false },
    abortSignal: req.signal,
    timeoutMs: visual ? 90_000 : 45_000,
    ...(visual ? { critic: see('critic') } : {}),
    generateText: callWith('critic'),
    judgeText: callWith('judge'),
  });
  // A failed repair hands the allowance slot back.
  if (!response.ok) await access.release();
  if (access.rate) for (const [name, value] of Object.entries(rateLimitHeaders(access.rate))) response.headers.set(name, value);
  return response;
}
