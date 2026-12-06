import type { RateLimit } from "#/lib/rate-limit";

export type RateLimitRule = RateLimit & { per: "address" | "all" };

export const RATE_LIMITS = {
  session: { burst: 20, refillMs: 3_000, per: "address" },
  merchantSession: { burst: 10, refillMs: 10_000, per: "address" },
  registryReads: { burst: 20, refillMs: 1_000, per: "all" },
  pay: { burst: 10, refillMs: 6_000, per: "address" },
  charges: { burst: 30, refillMs: 2_000, per: "address" },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitName = keyof typeof RATE_LIMITS;
