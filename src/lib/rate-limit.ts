/**
 * In-process sliding-window rate limiter.
 *
 * Used to throttle credential endpoints (login, register, invite acceptance)
 * and translation job creation. State is per process — correct for a single
 * deployment instance. For horizontally scaled production put the same
 * interface in front of Redis or Postgres; the call sites do not change.
 */

type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5000;

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export function rateLimit(
  key: string,
  { limit, windowMs }: { limit: number; windowMs: number },
): RateLimitResult {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket) {
    if (buckets.size > MAX_BUCKETS) buckets.clear();
    buckets.set(key, { hits: [now] });
    return { ok: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  const cutoff = now - windowMs;
  bucket.hits = bucket.hits.filter((t) => t > cutoff);

  if (bucket.hits.length >= limit) {
    const oldest = bucket.hits[0];
    return {
      ok: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }

  bucket.hits.push(now);
  return { ok: true, remaining: limit - bucket.hits.length, retryAfterSeconds: 0 };
}

/** Periodic housekeeping so long-lived processes do not accumulate dead keys. */
setInterval(() => {
  const cutoff = Date.now() - 10 * 60_000;
  for (const [key, bucket] of buckets) {
    bucket.hits = bucket.hits.filter((t) => t > cutoff);
    if (bucket.hits.length === 0) buckets.delete(key);
  }
}, 60_000).unref?.();

/** Test seam: wipe state between cases. */
export function resetRateLimits(): void {
  buckets.clear();
}
