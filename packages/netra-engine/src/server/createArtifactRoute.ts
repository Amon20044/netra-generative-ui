import { readTextLimited } from "../utils/readLimited.js";
import { createArtifactStreamResponse } from "./createArtifactStreamResponse.js";
import type {
  CoreMessage,
  CreateArtifactStreamResponseOptions,
} from "../types/server.js";

/** Per-request fields a browser may set. Everything else stays under server control. */
const CLIENT_FIELDS = ["mode", "visuals", "preferences", "game", "stylePreset", "allowVideoEmbeds", "allowForms", "scenes", "visualSources"] as const;

export type ArtifactRouteOptions = Omit<
  CreateArtifactStreamResponseOptions,
  "messages" | "abortSignal"
>;

export interface ArtifactRouteConfig {
  /** Server-side options, or a function deriving them from the request (auth, per-user model, data). */
  options: ArtifactRouteOptions | ((request: Request, body: ArtifactRouteBody) => ArtifactRouteOptions | Promise<ArtifactRouteOptions>);
  /** Max request body size in characters. Default 1,000,000. */
  maxBodyChars?: number;
  /** Max messages kept from the conversation. Default 60. */
  maxMessages?: number;
  /** Fields from the browser's JSON body that are honoured. Defaults include presentation hints and prior scenes and visual sources for editing. */
  allowClientFields?: readonly string[];
}

export interface ArtifactRouteBody {
  messages: CoreMessage[];
  [key: string]: unknown;
}

const ROLES = new Set(["user", "assistant", "system"]);

/**
 * One-liner server wiring: returns a `POST` handler for any Web-standard
 * framework (Next.js route handlers, Cloudflare Workers, Hono, ...).
 *
 *   export const POST = createArtifactRoute({ options: { generateTextStream } });
 *
 * It validates the body, whitelists the client-settable fields, streams the
 * response and forwards the request's abort signal.
 */
export function createArtifactRoute(config: ArtifactRouteConfig): (request: Request) => Promise<Response> {
  const maxBody = config.maxBodyChars ?? 1_000_000;
  const maxMessages = config.maxMessages ?? 60;
  const allowed = new Set<string>(config.allowClientFields ?? CLIENT_FIELDS);

  return async function POST(request: Request): Promise<Response> {
    let body: ArtifactRouteBody;
    try {
      // Bounded: reading stops the moment the body passes the limit (never buffer an oversized or endless body).
      const text = await readTextLimited(request, maxBody);
      if (text === null) return json({ error: "Request too large." }, 413);
      body = JSON.parse(text) as ArtifactRouteBody;
    } catch {
      return json({ error: "Send valid JSON." }, 400);
    }

    const messages = body?.messages;
    if (
      !Array.isArray(messages) ||
      messages.length === 0 ||
      messages.length > maxMessages ||
      messages.some((m) => !m || !ROLES.has(String(m.role)) || typeof m.content !== "string")
    ) {
      return json({ error: "Send a valid conversation." }, 400);
    }

    const server = typeof config.options === "function" ? await config.options(request, body) : config.options;
    const fromClient: Record<string, unknown> = {};
    for (const key of allowed) if (body[key] !== undefined) fromClient[key] = body[key];

    const response = createArtifactStreamResponse({
      // Client hints first, so anything the server sets always wins.
      ...(fromClient as Partial<CreateArtifactStreamResponseOptions>),
      ...server,
      messages,
      abortSignal: request.signal,
    } as CreateArtifactStreamResponseOptions);
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
}

function json(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
