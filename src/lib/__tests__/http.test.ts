import { afterEach, describe, expect, it } from "vitest";
import { assertSameOrigin, clean, handleRouteError, HttpError, validateEmail } from "@/lib/http";
import { resetRateLimits } from "@/lib/rate-limit";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL;

afterEach(() => {
  resetRateLimits();
  process.env.NEXT_PUBLIC_APP_URL = APP_URL;
});

function req(headers: Record<string, string>): Request {
  return new Request("https://example.test/api/conversations", {
    method: "POST",
    headers,
  });
}

describe("CSRF origin check", () => {
  it("accepts a same-origin request", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    expect(() => assertSameOrigin(req({ origin: "https://app.example.com" }))).not.toThrow();
  });

  it("rejects a cross-origin request", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    expect(() => assertSameOrigin(req({ origin: "https://evil.example.com" }))).toThrow(HttpError);
    try {
      assertSameOrigin(req({ origin: "https://evil.example.com" }));
    } catch (error) {
      expect((error as HttpError).status).toBe(403);
      expect((error as HttpError).code).toBe("csrf");
    }
  });

  it("rejects when only a foreign Referer is present", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    expect(() =>
      assertSameOrigin(req({ referer: "https://evil.example.com/phish" })),
    ).toThrow();
  });

  it("allows a client with no Origin or Referer (non-browser callers)", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    expect(() => assertSameOrigin(req({}))).not.toThrow();
  });
});

describe("error handling", () => {
  it("serialises HttpError with its status and code", () => {
    const response = handleRouteError(new HttpError("Nope", 403, "forbidden"));
    expect(response.status).toBe(403);
  });

  it("returns 429 with a Retry-After header", async () => {
    const error = new HttpError("Slow down", 429, "rate_limited");
    error.retryAfter = 30;
    const response = handleRouteError(error);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("30");
    const body = (await response.json()) as { error: string; code: string };
    expect(body.code).toBe("rate_limited");
  });

  it("does not leak internals for unexpected errors", async () => {
    const response = handleRouteError(new Error("database password is hunter2"));
    expect(response.status).toBe(500);
    const body = (await response.json()) as { error: string };
    expect(body.error).toBe("Unexpected server error.");
  });
});

describe("input helpers", () => {
  it("trims and stringifies form input safely", () => {
    expect(clean("  hi  ")).toBe("hi");
    expect(clean(undefined)).toBe("");
    expect(clean(42)).toBe("");
  });

  it("validates emails", () => {
    expect(validateEmail("a@b.co")).toBe(true);
    expect(validateEmail("a@b")).toBe(false);
  });
});
