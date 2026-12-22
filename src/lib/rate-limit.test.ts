import { describe, expect, it } from "vitest";

import { createRateLimiter, getClientIp, type RateLimitBucket, rateLimitResponse } from "./rate-limit";

describe("createRateLimiter", () => {
  it("allows requests up to the limit and rejects subsequent ones within the window", () => {
    let now = 1_000_000;
    const limiter = createRateLimiter({ now: () => now });

    expect(limiter.check({ key: "k", limit: 2, windowMs: 60_000 })).toEqual({
      allowed: true,
      remaining: 1,
      resetAt: 1_060_000,
      retryAfterSeconds: 0,
    });

    now += 10_000;
    expect(limiter.check({ key: "k", limit: 2, windowMs: 60_000 })).toEqual({
      allowed: true,
      remaining: 0,
      resetAt: 1_060_000,
      retryAfterSeconds: 0,
    });

    now += 5_000;
    expect(limiter.check({ key: "k", limit: 2, windowMs: 60_000 })).toEqual({
      allowed: false,
      remaining: 0,
      resetAt: 1_060_000,
      retryAfterSeconds: 45,
    });
  });

  it("resets the window once the window boundary is reached", () => {
    let now = 1_000_000;
    const limiter = createRateLimiter({ now: () => now });

    expect(limiter.check({ key: "k", limit: 1, windowMs: 10_000 }).allowed).toBe(true);

    now += 9_999;
    const blocked = limiter.check({ key: "k", limit: 1, windowMs: 10_000 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1);

    now += 1;
    expect(limiter.check({ key: "k", limit: 1, windowMs: 10_000 })).toEqual({
      allowed: true,
      remaining: 0,
      resetAt: 1_020_000,
      retryAfterSeconds: 0,
    });
  });

  it("tracks separate keys independently", () => {
    const limiter = createRateLimiter({ now: () => 5_000 });

    expect(limiter.check({ key: "a", limit: 1, windowMs: 60_000 }).allowed).toBe(true);
    expect(limiter.check({ key: "a", limit: 1, windowMs: 60_000 }).allowed).toBe(false);
    expect(limiter.check({ key: "b", limit: 1, windowMs: 60_000 }).allowed).toBe(true);
  });

  it("uses an injected store and prunes expired entries when the store grows large", () => {
    let now = 0;
    const store = new Map<string, RateLimitBucket>();
    const limiter = createRateLimiter({ now: () => now, store, pruneThreshold: 3 });

    limiter.check({ key: "k1", limit: 5, windowMs: 1_000 });
    limiter.check({ key: "k2", limit: 5, windowMs: 1_000 });
    limiter.check({ key: "k3", limit: 5, windowMs: 10_000 });
    expect(store.size).toBe(3);

    now = 2_000;
    limiter.check({ key: "k4", limit: 5, windowMs: 10_000 });

    expect(store.has("k1")).toBe(false);
    expect(store.has("k2")).toBe(false);
    expect(store.has("k3")).toBe(true);
    expect(store.has("k4")).toBe(true);
  });

  it("resets all tracked buckets on reset()", () => {
    const limiter = createRateLimiter({ now: () => 0 });
    limiter.check({ key: "a", limit: 1, windowMs: 60_000 });
    expect(limiter.check({ key: "a", limit: 1, windowMs: 60_000 }).allowed).toBe(false);

    limiter.reset();
    expect(limiter.check({ key: "a", limit: 1, windowMs: 60_000 }).allowed).toBe(true);
  });
});

describe("getClientIp", () => {
  it("reads the first address from x-forwarded-for", () => {
    const headers = new Headers({ "x-forwarded-for": " 203.0.113.5 , 10.0.0.1 " });
    expect(getClientIp(headers)).toBe("203.0.113.5");
  });

  it("falls back to x-real-ip when x-forwarded-for is absent or blank", () => {
    expect(getClientIp(new Headers({ "x-real-ip": " 198.51.100.7 " }))).toBe("198.51.100.7");
    expect(getClientIp(new Headers({ "x-forwarded-for": " , ", "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
  });

  it("falls back to unknown when no IP header is present", () => {
    expect(getClientIp(new Headers())).toBe("unknown");
  });
});

describe("rateLimitResponse", () => {
  it("returns 429 with Retry-After header and error message", async () => {
    const res = rateLimitResponse(
      { allowed: false, remaining: 0, resetAt: 60_000, retryAfterSeconds: 42 },
      "Slow down.",
    );

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(await res.json()).toEqual({ error: "Slow down." });
  });
});
