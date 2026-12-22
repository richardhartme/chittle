export type RateLimitBucket = {
  count: number;
  resetAt: number;
};

export type RateLimitStore = {
  get(key: string): RateLimitBucket | undefined;
  set(key: string, bucket: RateLimitBucket): void;
  delete(key: string): void;
  entries(): IterableIterator<[string, RateLimitBucket]>;
  clear(): void;
  readonly size: number;
};

export type RateLimitInput = {
  key: string;
  limit: number;
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
};

export type RateLimiterOptions = {
  now?: () => number;
  store?: RateLimitStore;
  pruneThreshold?: number;
};

export type RateLimiter = {
  check(input: RateLimitInput): RateLimitResult;
  reset(): void;
  setClock(now: () => number): void;
};

const DEFAULT_PRUNE_THRESHOLD = 1000;

/**
 * Fixed-window in-process rate limiter suitable for Chittle's single-container deployment.
 * Accepts an injectable clock and store for deterministic testing without sleeps.
 */
export function createRateLimiter({
  now = Date.now,
  store = new Map<string, RateLimitBucket>(),
  pruneThreshold = DEFAULT_PRUNE_THRESHOLD,
}: RateLimiterOptions = {}): RateLimiter {
  let clock = now;

  function prune(currentTime: number) {
    if (store.size < pruneThreshold) return;
    for (const [key, bucket] of store.entries()) {
      if (bucket.resetAt <= currentTime) store.delete(key);
    }
  }

  return {
    check({ key, limit, windowMs }) {
      const currentTime = clock();
      prune(currentTime);

      const existing = store.get(key);
      if (!existing || existing.resetAt <= currentTime) {
        const resetAt = currentTime + windowMs;
        store.set(key, { count: 1, resetAt });
        return {
          allowed: true,
          remaining: Math.max(0, limit - 1),
          resetAt,
          retryAfterSeconds: 0,
        };
      }

      if (existing.count >= limit) {
        return {
          allowed: false,
          remaining: 0,
          resetAt: existing.resetAt,
          retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - currentTime) / 1000)),
        };
      }

      existing.count += 1;
      return {
        allowed: true,
        remaining: Math.max(0, limit - existing.count),
        resetAt: existing.resetAt,
        retryAfterSeconds: 0,
      };
    },
    reset() {
      store.clear();
      clock = now;
    },
    setClock(nextNow) {
      clock = nextNow;
    },
  };
}

const defaultLimiter = createRateLimiter();

export function checkRateLimit(input: RateLimitInput): RateLimitResult {
  return defaultLimiter.check(input);
}

export function resetRateLimits(): void {
  defaultLimiter.reset();
}

export function setRateLimitClock(now: () => number): void {
  defaultLimiter.setClock(now);
}

export function getClientIp(headerList: Pick<Headers, "get">): string {
  const forwarded = headerList.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = headerList.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "unknown";
}

export class RateLimitError extends Error {
  constructor(
    public readonly result: RateLimitResult,
    message = "Too many requests. Try again shortly.",
  ) {
    super(message);
    this.name = "RateLimitError";
  }
}

export function rateLimitResponse(result: RateLimitResult, error = "Too many requests. Try again shortly."): Response {
  return Response.json(
    { error },
    {
      status: 429,
      headers: { "Retry-After": String(result.retryAfterSeconds) },
    },
  );
}
