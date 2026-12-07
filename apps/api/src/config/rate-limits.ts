import type { RateLimit } from "#/lib/rate-limit";

export type RateLimitRule = RateLimit & {
  per: "address" | "all" | "charge";
};

export const RATE_LIMITS = {
  session: { burst: 20, refillMs: 3_000, per: "address" },
  merchantSession: { burst: 10, refillMs: 10_000, per: "address" },
  registryReads: { burst: 20, refillMs: 1_000, per: "all" },
  readCharge: { burst: 30, refillMs: 2_000, per: "address" },
  payCharge: { burst: 10, refillMs: 6_000, per: "address" },
  reportPayment: { burst: 10, refillMs: 6_000, per: "address" },
  buildsPerCharge: { burst: 20, refillMs: 30_000, per: "charge" },
  charges: { burst: 30, refillMs: 2_000, per: "address" },
  sponsoredPayments: { burst: 60, refillMs: 1_000, per: "all" },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitName = keyof typeof RATE_LIMITS;
