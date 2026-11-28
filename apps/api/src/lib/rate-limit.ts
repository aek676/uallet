/** Up to `burst` calls at once, then one more every `refillMs`. */
export type RateLimit = { burst: number; refillMs: number };

export type RateLimitDecision =
  | { ok: true }
  | { ok: false; retryAfterMs: number };

export type RateLimiter = {
  /** Spends one call of `key`, or says how long until it has one. */
  take(key: string): RateLimitDecision;
};

export type RateLimiterOptions = RateLimit & {
  /** How many keys it remembers (10 000 by default). */
  maxKeys?: number;
  now?: () => number;
};

const DEFAULT_MAX_KEYS = 10_000;

/**
 * An in-memory token bucket per key (GCRA). It keeps one number per key: the
 * time its bucket is full again. A refused call spends nothing, so retrying
 * too soon doesn't push the wait further. Memory is bounded by `maxKeys`:
 * a new key at capacity first drops the keys whose bucket is full, then the
 * one idle the longest.
 */
export function createRateLimiter({
  burst,
  refillMs,
  maxKeys = DEFAULT_MAX_KEYS,
  now = Date.now,
}: RateLimiterOptions): RateLimiter {
  if (!Number.isInteger(burst) || burst < 1) {
    throw new RangeError(`burst must be a positive integer, got ${burst}`);
  }
  if (!Number.isInteger(refillMs) || refillMs <= 0) {
    throw new RangeError(
      `refillMs must be a positive integer, got ${refillMs}`,
    );
  }
  if (!Number.isInteger(maxKeys) || maxKeys < 1) {
    throw new RangeError(`maxKeys must be a positive integer, got ${maxKeys}`);
  }

  // When each key's bucket is full again ("theoretical arrival time").
  const tats = new Map<string, number>();

  function makeRoom(time: number) {
    for (const [key, tat] of tats) {
      if (tat <= time) tats.delete(key);
    }
    if (tats.size >= maxKeys) {
      const oldest = tats.keys().next();
      if (oldest.done !== true) tats.delete(oldest.value);
    }
  }

  return {
    take(key) {
      const time = now();
      const tat = tats.get(key);
      const base = Math.max(tat ?? time, time);
      const allowAt = base + refillMs - burst * refillMs;
      if (allowAt > time) {
        return { ok: false, retryAfterMs: allowAt - time };
      }
      if (tat === undefined && tats.size >= maxKeys) makeRoom(time);
      // Re-inserted, so the first key in the map is the one idle the longest.
      tats.delete(key);
      tats.set(key, base + refillMs);
      return { ok: true };
    },
  };
}

/** `retryAfterMs` as a `Retry-After` header: whole seconds, at least 1. */
export function retryAfterSeconds(retryAfterMs: number): number {
  return Math.max(1, Math.ceil(retryAfterMs / 1000));
}
