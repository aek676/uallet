import { EMAIL_CODE_RESEND_MS } from "@repo/accounts/email-code";

import type { RateLimit } from "#/lib/rate-limit";

export type RateLimitRule = RateLimit & {
  per: "account" | "address" | "all" | "charge" | "email";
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
  emailCodeResend: { burst: 1, refillMs: EMAIL_CODE_RESEND_MS, per: "email" },
  emailCodesPerEmail: { burst: 5, refillMs: 12 * 60_000, per: "email" },
  emailCodesSent: { burst: 60, refillMs: 1_000, per: "all" },
  emailCodeChecks: { burst: 120, refillMs: 500, per: "all" },
  studentWallet: { burst: 10, refillMs: 6_000, per: "account" },
  challenges: { burst: 600, refillMs: 100, per: "all" },
  studentLogin: { burst: 10, refillMs: 6_000, per: "account" },
  studentSession: { burst: 30, refillMs: 2_000, per: "account" },
  accountDeletion: { burst: 10, refillMs: 6_000, per: "account" },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitName = keyof typeof RATE_LIMITS;
