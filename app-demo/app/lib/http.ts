/** A request problem with the HTTP status to answer with. */
export class RequestError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** Read a JSON body while enforcing a byte limit, so a hostile client cannot make the Worker buffer megabytes. */
export async function readJsonLimited(request: Request, maxBytes = 1_000_000): Promise<unknown> {
  if (!request.body) throw new RequestError('Empty request.', 400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '', size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new RequestError('That request is too large.', 413); }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    try { return JSON.parse(text); } catch { throw new RequestError('Expected valid JSON.', 400); }
  } finally { reader.releaseLock(); }
}
