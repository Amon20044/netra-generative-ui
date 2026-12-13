/**
 * Read a request body as text, stopping as soon as it passes `maxChars` (decoded characters), so an oversized or endless body never
 * sits in memory. A declared Content-Length that cannot fit (more than 4 bytes per allowed character) is refused before reading.
 * Returns null when the body is too large.
 */
export async function readTextLimited(request: Request, maxChars: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxChars * 4) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > maxChars) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
    }
    text += decoder.decode();
    return text.length > maxChars ? null : text;
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
}
