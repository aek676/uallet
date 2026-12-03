import { type Address, isAddress } from "@solana/kit";
import { Elysia } from "elysia";

import { RATE_LIMITS, type RateLimitName } from "#/config/rate-limits";
import {
  createRateLimiter,
  type RateLimit,
  type RateLimiter,
  retryAfterSeconds,
} from "#/lib/rate-limit";
import { requestLogging } from "#/plugins/request-logging";

export type RateLimiters = Record<RateLimitName, RateLimiter>;

export function createRateLimiters(
  overrides: Partial<Record<RateLimitName, RateLimit>> = {},
): RateLimiters {
  const limiter = (name: RateLimitName) =>
    createRateLimiter(overrides[name] ?? RATE_LIMITS[name]);
  return {
    session: limiter("session"),
    merchantSession: limiter("merchantSession"),
    registryReads: limiter("registryReads"),
    pay: limiter("pay"),
    charges: limiter("charges"),
  };
}

function verifiedAddress(context: object): Address | undefined {
  if (!("address" in context)) return undefined;
  const { address } = context;
  return typeof address === "string" && isAddress(address)
    ? address
    : undefined;
}

export function rateLimit(limiters: RateLimiters) {
  return new Elysia().use(requestLogging).macro({
    rateLimit: (names: readonly RateLimitName[]) => ({
      beforeHandle(context) {
        const address = verifiedAddress(context);
        for (const name of names) {
          let key = "all";
          if (RATE_LIMITS[name].per === "address") {
            if (address === undefined) {
              throw new Error(
                `The ${name} rate limit needs a verified address: use it with the auth, merchantAuth or identity macro`,
              );
            }
            key = address;
          }
          const decision = limiters[name].take(key);
          if (!decision.ok) {
            const retryAfter = retryAfterSeconds(decision.retryAfterMs);
            context.set.headers["retry-after"] = String(retryAfter);
            context.log.warn(
              { address, limit: name, retryAfter },
              "Rate limited",
            );
            return context.status(429, { error: "rate_limited" as const });
          }
        }
        return undefined;
      },
    }),
  });
}

export type RateLimitPlugin = ReturnType<typeof rateLimit>;
