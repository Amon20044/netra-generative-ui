/** Use the routed URL, never a forwarded hostname, to decide where a request landed. */
export function loopbackRequest(request: Request): boolean {
  const { hostname } = new URL(request.url);
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

/** Local chat is device-scoped. The account test server and production always keep the sign-in wall. */
export function localGuestChat(request: Request): boolean {
  if (process.env.NODE_ENV !== 'development' || process.env.NETRA_DEV_OTP === '1' || !loopbackRequest(request)) return false;
  if (request.headers.has('X-Netra-Account') || request.headers.has('Authorization')) return false;
  const url = new URL(request.url);
  const host = request.headers.get('Host');
  const origin = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  return (!host || host.toLowerCase() === url.host)
    && (origin === null || origin === url.origin)
    && (!site || site === 'same-origin' || site === 'none');
}
