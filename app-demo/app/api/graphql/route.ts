import { executeStoreQuery, STORE_SCHEMA, storeQueryFor } from '../../lib/graphql-demo';
import { readJsonLimited } from '../../lib/http';

export const dynamic = 'force-dynamic';

const HEADERS = { 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };

/** The demo store's schema and an example query (open it in a browser). */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get('query');
  if (q) return Response.json(executeStoreQuery(q), { headers: HEADERS });
  return Response.json({ schema: STORE_SCHEMA, example: storeQueryFor('this month') }, { headers: HEADERS });
}

/** POST { query, variables? } -> { data } or { errors }, like any GraphQL server. */
export async function POST(request: Request) {
  let body: { query?: unknown; variables?: unknown };
  try { body = (await readJsonLimited(request, 20_000)) as typeof body; } catch { return Response.json({ errors: [{ message: 'Send JSON: { "query": "..." }' }] }, { status: 400, headers: HEADERS }); }
  const variables = body.variables && typeof body.variables === 'object' && !Array.isArray(body.variables) ? (body.variables as Record<string, unknown>) : {};
  const result = executeStoreQuery(String(body.query ?? ''), variables);
  return Response.json(result, { status: result.errors ? 400 : 200, headers: HEADERS });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...HEADERS, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'content-type' } });
}
