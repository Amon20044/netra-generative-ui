/**
 * Worker entry. vinext serves the app (no Durable Objects). OAuth discovery documents under `/.well-known/` are answered here, before
 * the app router, because route segments cannot start with a dot.
 */
import handler from 'vinext/server/fetch-handler';
import { wellKnown } from '../app/lib/oauth';

export * from 'vinext/server/fetch-handler';

type Fetch = (request: Request, env: unknown, ctx: unknown) => Response | Promise<Response>;
const app = handler as unknown as { fetch: Fetch } & Record<string, unknown>;

export default {
  ...app,
  fetch(request: Request, env: unknown, ctx: unknown) {
    const url = new URL(request.url);
    if ((request.method === 'GET' || request.method === 'HEAD') && /^\/guide(?:\/|$)/.test(url.pathname)) {
      const path = url.pathname.slice(6).replace(/(\/index\.html|\.html|\/)$/, '').replace(/^\/netra-ui(?=\/|$)/, '/ui');
      url.pathname = '/docs' + path;
      return Response.redirect(url, 301);
    }
    if (/^\/agent\/netra-artifacts\.mdc?$/.test(url.pathname)) {
      url.pathname = url.pathname.replace('netra-artifacts', 'netra-engine');
      return Response.redirect(url, 301);
    }
    return wellKnown(request) ?? app.fetch(request, env, ctx);
  },
};
