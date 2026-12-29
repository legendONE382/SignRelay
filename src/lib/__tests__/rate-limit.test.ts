import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rateLimit, resetRateLimits } from "@/lib/rate-limit";

describe("rate limiting", () => {
  beforeEach(() => resetRateLimits());
  afterEach(() => resetRateLimits());

  it("allows requests up to the limit", () => {
    for (let i = 0; i < 4; i += 1) {
      expect(rateLimit("login", { limit: 5, windowMs: 1000 }).ok).toBe(true);
    }
  });

  it("blocks the request after the limit is exhausted", () => {
    for (let i = 0; i < 5; i += 1) rateLimit("login", { limit: 5, windowMs: 60_000 });
    const blocked = rateLimit("login", { limit: 5, windowMs: 60_000 });
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.remaining).toBe(0);
  });

  it("keeps buckets independent per key", () => {
    for (let i = 0; i < 5; i += 1) rateLimit("a", { limit: 5, windowMs: 60_000 });
    expect(rateLimit("a", { limit: 5, windowMs: 60_000 }).ok).toBe(false);
    expect(rateLimit("b", { limit: 5, windowMs: 60_000 }).ok).toBe(true);
  });

  it("frees capacity once the window elapses", async () => {
    for (let i = 0; i < 5; i += 1) rateLimit("slide", { limit: 5, windowMs: 20 });
    expect(rateLimit("slide", { limit: 5, windowMs: 20 }).ok).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(rateLimit("slide", { limit: 5, windowMs: 20 }).ok).toBe(true);
  });
});
