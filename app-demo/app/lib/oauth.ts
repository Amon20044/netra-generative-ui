/**
 * OAuth 2.1 for the hosted MCP server, as the MCP authorization spec asks: protected-resource metadata (RFC 9728), authorization-server
 * metadata (RFC 8414), dynamic client registration for public clients (RFC 7591), the authorization-code grant with PKCE S256 only, and
 * rotating refresh tokens. Access tokens are opaque (`nk_oat_…`, one hour) and stored hashed beside connector keys, so revoking one in the
 * account page cuts the connector off at once.
 */
import { json, now, randomToken, sha256, type D1Like } from './cloud-db';
import { track } from './auth';

export const OAUTH_SCOPES = ['workspace', 'generate'] as const;
const ACCESS_TTL_SEC = 3600;
const REFRESH_TTL_MS = 60 * 86_400_000;
const CODE_TTL_MS = 5 * 60_000;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };

export class OAuthError extends Error {
  constructor(public error: string, description: string, public status = 400) { super(description); }
}
export const oauthErrorResponse = (e: unknown) => e instanceof OAuthError
  ? json({ error: e.error, error_description: e.message }, e.status, CORS)
  : json({ error: 'server_error', error_description: 'Try again.' }, 500, CORS);

export function resourceUrl(origin: string) { return `${origin}/mcp`; }

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [...OAUTH_SCOPES],
    service_documentation: `${origin}/docs/agent`,
  };
}

export function protectedResourceMetadata(origin: string) {
  return { resource: resourceUrl(origin), authorization_servers: [origin], scopes_supported: [...OAUTH_SCOPES], bearer_methods_supported: ['header'], resource_name: 'Netra MCP', resource_documentation: `${origin}/docs/agent` };
}

/** Answers the `/.well-known/…` discovery documents (served by the Worker entry before the app router). */
export function wellKnown(request: Request): Response | null {
  const url = new URL(request.url);
  if (!url.pathname.startsWith('/.well-known/oauth-')) return null;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  const headers = { ...CORS, 'Cache-Control': 'public, max-age=3600' };
  if (url.pathname === '/.well-known/oauth-authorization-server' || url.pathname.startsWith('/.well-known/oauth-authorization-server/')) return Response.json(authorizationServerMetadata(url.origin), { headers });
  if (url.pathname === '/.well-known/oauth-protected-resource' || url.pathname.startsWith('/.well-known/oauth-protected-resource/')) return Response.json(protectedResourceMetadata(url.origin), { headers });
  return null;
}

function validRedirect(uri: unknown): uri is string {
  if (typeof uri !== 'string' || uri.length > 500) return false;
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    // Private-use schemes of native apps (cursor://, vscode://), never script or file schemes.
    return /^[a-z][a-z0-9+.-]{2,}:$/.test(u.protocol) && !['javascript:', 'data:', 'file:', 'vbscript:', 'blob:'].includes(u.protocol);
  } catch { return false; }
}

export async function registerClient(db: D1Like, body: Record<string, unknown>) {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!uris.length || uris.length > 10 || !uris.every(validRedirect)) throw new OAuthError('invalid_redirect_uri', 'Register 1 to 10 https, loopback or app redirect URIs.');
  if (body.token_endpoint_auth_method && body.token_endpoint_auth_method !== 'none') throw new OAuthError('invalid_client_metadata', 'Only public clients (token_endpoint_auth_method "none") are supported.');
  const name = (typeof body.client_name === 'string' ? body.client_name : 'MCP client').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 80) || 'MCP client';
  const clientId = `nc_${randomToken(24)}`;
  const t = now();
  await db.prepare('INSERT INTO oauth_clients (client_id, name, redirect_uris, created_at) VALUES (?, ?, ?, ?)').bind(clientId, name, JSON.stringify(uris), t).run();
  return { client_id: clientId, client_id_issued_at: Math.floor(t / 1000), client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
}

export interface AuthorizeParams { clientId: string; redirectUri: string; challenge: string; scopes: string[]; state?: string; resource?: string; clientName: string }

/** Validates an authorization request. Errors before the redirect URI is trusted are shown to the user, never redirected. */
export async function checkAuthorize(db: D1Like, origin: string, q: Record<string, string | null | undefined>): Promise<AuthorizeParams> {
  const client = q.client_id ? await db.prepare('SELECT client_id, name, redirect_uris FROM oauth_clients WHERE client_id = ?').bind(q.client_id).first<{ client_id: string; name: string; redirect_uris: string }>() : null;
  if (!client) throw new OAuthError('invalid_client', 'Unknown client. Reconnect from your AI app.');
  const uris = JSON.parse(client.redirect_uris) as string[];
  if (!q.redirect_uri || !uris.includes(q.redirect_uri)) throw new OAuthError('invalid_request', 'The redirect address does not match this client.');
  if (q.response_type !== 'code') throw new OAuthError('unsupported_response_type', 'Only the authorization code flow is supported.');
  if (!q.code_challenge || q.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge)) throw new OAuthError('invalid_request', 'PKCE with S256 is required.');
  const scopes = (q.scope || OAUTH_SCOPES.join(' ')).split(/\s+/).filter(Boolean);
  if (!scopes.every((s) => (OAUTH_SCOPES as readonly string[]).includes(s))) throw new OAuthError('invalid_scope', `Scopes: ${OAUTH_SCOPES.join(', ')}.`);
  if (q.resource && q.resource !== resourceUrl(origin) && q.resource !== origin && q.resource !== `${origin}/`) throw new OAuthError('invalid_target', 'This server only issues tokens for its own MCP endpoint.');
  return { clientId: client.client_id, redirectUri: q.redirect_uri, challenge: q.code_challenge, scopes, state: q.state ?? undefined, resource: q.resource ?? undefined, clientName: client.name };
}

export async function issueCode(db: D1Like, accountId: string, p: AuthorizeParams, origin: string): Promise<string> {
  const code = randomToken(48);
  await db.prepare('INSERT INTO oauth_codes (code_hash, client_id, account_id, redirect_uri, challenge, scopes, resource, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(await sha256(code), p.clientId, accountId, p.redirectUri, p.challenge, p.scopes.join(' '), p.resource ?? null, now() + CODE_TTL_MS).run();
  await track(`acct:${accountId}`, 'connector.authorized', { client: p.clientName });
  const url = new URL(p.redirectUri);
  url.searchParams.set('code', code);
  if (p.state) url.searchParams.set('state', p.state);
  url.searchParams.set('iss', origin);
  return url.toString();
}

async function s256(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  let bin = '';
  for (const b of digest) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function mint(db: D1Like, accountId: string, clientId: string, scopes: string, clientName: string, replace?: string) {
  const access = `nk_oat_${randomToken(40)}`;
  const refresh = `nk_ort_${randomToken(48)}`;
  const t = now();
  if (replace) {
    await db.prepare('UPDATE api_keys SET key_hash = ?, prefix = ?, refresh_hash = ?, expires_at = ?, last_used_at = ? WHERE id = ?')
      .bind(await sha256(access), access.slice(0, 12), await sha256(refresh), t + ACCESS_TTL_SEC * 1000, t, replace).run();
  } else {
    await db.prepare("INSERT INTO api_keys (id, account_id, name, kind, prefix, key_hash, scopes, client_id, refresh_hash, created_at, expires_at) VALUES (?, ?, ?, 'oauth', ?, ?, ?, ?, ?, ?, ?)")
      .bind(`key_${randomToken(12)}`, accountId, clientName.slice(0, 60), access.slice(0, 12), await sha256(access), scopes, clientId, await sha256(refresh), t, t + ACCESS_TTL_SEC * 1000).run();
  }
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_SEC, refresh_token: refresh, scope: scopes };
}

export async function exchangeToken(db: D1Like, form: Record<string, string>) {
  if (form.grant_type === 'authorization_code') {
    const codeHash = await sha256(form.code || '');
    const row = await db.prepare('SELECT client_id, account_id, redirect_uri, challenge, scopes, expires_at FROM oauth_codes WHERE code_hash = ?').bind(codeHash)
      .first<{ client_id: string; account_id: string; redirect_uri: string; challenge: string; scopes: string; expires_at: number }>();
    // A code works once, whatever happens next.
    if (row) await db.prepare('DELETE FROM oauth_codes WHERE code_hash = ?').bind(codeHash).run();
    if (!row || row.expires_at < now()) throw new OAuthError('invalid_grant', 'The code is invalid or expired.');
    if (form.client_id !== row.client_id || form.redirect_uri !== row.redirect_uri) throw new OAuthError('invalid_grant', 'The code was issued to another client or redirect.');
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(form.code_verifier || '') || (await s256(form.code_verifier!)) !== row.challenge) throw new OAuthError('invalid_grant', 'PKCE verification failed.');
    const client = await db.prepare('SELECT name FROM oauth_clients WHERE client_id = ?').bind(row.client_id).first<{ name: string }>();
    await track(`acct:${row.account_id}`, 'connector.token_issued', { client: client?.name ?? 'client' });
    return mint(db, row.account_id, row.client_id, row.scopes, client?.name ?? 'MCP client');
  }
  if (form.grant_type === 'refresh_token') {
    const row = await db.prepare("SELECT id, account_id, client_id, scopes, created_at, name FROM api_keys WHERE refresh_hash = ? AND kind = 'oauth' AND revoked_at IS NULL").bind(await sha256(form.refresh_token || ''))
      .first<{ id: string; account_id: string; client_id: string; scopes: string; created_at: number; name: string }>();
    if (!row || (form.client_id && form.client_id !== row.client_id) || row.created_at + REFRESH_TTL_MS < now()) throw new OAuthError('invalid_grant', 'The refresh token is invalid or expired.');
    return mint(db, row.account_id, row.client_id, row.scopes, row.name, row.id);
  }
  throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
}

export async function revokeToken(db: D1Like, token: string): Promise<void> {
  const hash = await sha256(token);
  await db.prepare("UPDATE api_keys SET revoked_at = ? WHERE kind = 'oauth' AND (key_hash = ? OR refresh_hash = ?) AND revoked_at IS NULL").bind(now(), hash, hash).run();
}

export async function readForm(request: Request): Promise<Record<string, string>> {
  const text = (await request.text()).slice(0, 8_000);
  if ((request.headers.get('Content-Type') || '').includes('application/json')) {
    try { return Object.fromEntries(Object.entries(JSON.parse(text) as Record<string, unknown>).map(([k, v]) => [k, String(v)])); } catch { return {}; }
  }
  return Object.fromEntries(new URLSearchParams(text));
}

export { CORS as OAUTH_CORS };
