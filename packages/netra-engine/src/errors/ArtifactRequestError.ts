import type { ArtifactErrorCode } from "../types/errors.js";

/** Largest error body we will read from a failed response. */
const MAX_ERROR_BODY_CHARS = 4000;

/**
 * Raised when the artifact endpoint answers with a non-2xx status. Carries what
 * the server said so apps can show a real message (and a countdown for 429s)
 * instead of a bare "Request failed with status N".
 */
export class ArtifactRequestError extends Error {
  readonly code: ArtifactErrorCode = "REQUEST_ERROR";
  /** HTTP status of the failed response. */
  readonly status: number;
  /** Application error code from the JSON body (`{ code }`), if any. */
  readonly serverCode?: string;
  /** Seconds to wait before retrying, from `Retry-After` or `{ retryAfter }`. */
  readonly retryAfterSec?: number;
  /** Epoch ms when the limit resets, from `{ resetAt }`, if provided. */
  readonly resetAt?: number;

  constructor(
    message: string,
    options: {
      status: number;
      serverCode?: string;
      retryAfterSec?: number;
      resetAt?: number;
    },
  ) {
    super(message);
    this.name = "ArtifactRequestError";
    this.status = options.status;
    this.serverCode = options.serverCode;
    this.retryAfterSec = options.retryAfterSec;
    this.resetAt = options.resetAt;
  }

  /** True for statuses where retrying the same request can succeed. */
  get retryable(): boolean {
    return [408, 409, 425, 429].includes(this.status) || this.status >= 500;
  }

  /** Build an error from a failed response, tolerating non-JSON bodies. */
  static async fromResponse(response: Response): Promise<ArtifactRequestError> {
    let message = `Request failed with status ${response.status}`;
    let serverCode: string | undefined;
    let retryAfterSec = parseRetryAfter(response.headers.get("Retry-After"));
    let resetAt: number | undefined;
    try {
      const text = (await response.text()).slice(0, MAX_ERROR_BODY_CHARS);
      const data: unknown = JSON.parse(text);
      if (data && typeof data === "object") {
        const body = data as Record<string, unknown>;
        if (typeof body.error === "string" && body.error.trim()) {
          message = body.error.trim();
        }
        if (typeof body.code === "string") serverCode = body.code;
        if (typeof body.retryAfter === "number" && body.retryAfter >= 0) {
          retryAfterSec ??= Math.ceil(body.retryAfter);
        }
        if (typeof body.resetAt === "number") resetAt = body.resetAt;
      }
    } catch {
      /* body was empty or not JSON: keep the generic message */
    }
    return new ArtifactRequestError(message, {
      status: response.status,
      serverCode,
      retryAfterSec,
      resetAt,
    });
  }
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - Date.now()) / 1000));
}
