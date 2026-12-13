import { handleMcp } from '../lib/mcp-server';

export const dynamic = 'force-dynamic';

/** Hosted MCP endpoint (Streamable HTTP). See app/lib/mcp-server.ts. */
export const POST = handleMcp;
export const GET = handleMcp;
export const DELETE = handleMcp;
export const OPTIONS = handleMcp;
