import { rateLimit } from "@/lib/rate-limit";

export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;
  retryAfter?: number;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function jsonError(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return Response.json({ error: message, ...extra }, { status });
}

export function ok<T extends Record<string, unknown>>(body: T, status = 200) {
  return Response.json(body, { status });
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    const parsed = (await req.json()) as T;
    return parsed ?? ({} as T);
  } catch {
    throw new HttpError("Request body must be valid JSON.", 400);
  }
}

/** App Router params are a Promise in Next 15+. */
export async function param<T>(ctx: { params: Promise<T> }): Promise<T> {
  return ctx.params;
}

export function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(value: string): boolean {
  return value.length <= 254 && EMAIL_RE.test(value);
}

/**
 * CSRF defence for state-changing requests.
 *
 * 1. `SameSite=Lax` session cookies are not sent on cross-site POSTs at all.
 * 2. When a browser *does* send an Origin/Referer we require it to match the
 *    configured app origin. Absent headers (curl, server-to-server) are allowed
 *    because they cannot carry a browser's ambient credentials in a way this
 *    check would meaningfully protect.
 */
export function assertSameOrigin(req: Request): void {
  const allowed = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  let allowedOrigin = "";
  try {
    allowedOrigin = new URL(allowed).origin;
  } catch {
    allowedOrigin = "http://localhost:3000";
  }

  const origin = req.headers.get("origin");
  const referer = req.headers.get("referer");
  const candidate = origin ?? (referer ? safeOrigin(referer) : null);

  if (candidate && candidate !== allowedOrigin) {
    throw new HttpError("Cross-origin request rejected.", 403, "csrf");
  }
}

function safeOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

export function clientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

/** Throws 429 with Retry-After when the bucket is exhausted. */
export function enforceRateLimit(
  req: Request,
  key: string,
  opts: { limit: number; windowMs: number },
): void {
  const result = rateLimit(`${key}:${clientIp(req)}`, opts);
  if (!result.ok) {
    const error = new HttpError(
      `Too many attempts. Try again in ${result.retryAfterSeconds} seconds.`,
      429,
      "rate_limited",
    );
    error.retryAfter = result.retryAfterSeconds;
    throw error;
  }
}

export function handleRouteError(error: unknown): Response {
  if (error instanceof HttpError) {
    const headers = new Headers({ "Content-Type": "application/json" });
    const retryAfter = error.retryAfter;
    if (error.status === 429 && retryAfter) headers.set("Retry-After", String(retryAfter));
    return new Response(
      JSON.stringify({ error: error.message, code: error.code ?? undefined }),
      { status: error.status, headers },
    );
  }
  // Unexpected failures are logged server-side only — internals never reach a client.
  console.error("[api] unhandled error", error);
  return jsonError("Unexpected server error.", 500);
}
