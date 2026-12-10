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
    readCharge: limiter("readCharge"),
    payCharge: limiter("payCharge"),
    reportPayment: limiter("reportPayment"),
    buildsPerCharge: limiter("buildsPerCharge"),
    charges: limiter("charges"),
    sponsoredPayments: limiter("sponsoredPayments"),
  };
}

function verifiedAddress(context: object): Address | undefined {
  if (!("address" in context)) return undefined;
  const { address } = context;
  return typeof address === "string" && isAddress(address)
    ? address
    : undefined;
}

/**
 * The route's `reference` parameter, if it's an address. A route without the
 * parameter is a configuration error; a value that isn't an address spends
 * nothing, since the handler will answer 404 without doing any work.
 */
function chargeReference(context: object): Address | undefined {
  if (!("params" in context)) {
    throw new Error(
      'The buildsPerCharge rate limit needs a "reference" route parameter: use it on a route with /:reference',
    );
  }
  const { params } = context;
  if (
    typeof params !== "object" ||
    params === null ||
    !("reference" in params)
  ) {
    throw new Error(
      'The buildsPerCharge rate limit needs a "reference" route parameter: use it on a route with /:reference',
    );
  }
  const { reference } = params;
  return typeof reference === "string" && isAddress(reference)
    ? reference
    : undefined;
}

export type ChargeBudget = (
  reference: Address,
) => { ok: true } | { ok: false; retryAfter: number };

/**
 * The budget of builds of one charge, for the handler to spend after it checks
 * that the payer is the session's: the `rateLimit` macro runs before that
 * check, so spending it there would let a 403 drain the budget of every payer
 * of the charge without building anything.
 */
export function createChargeBudget({ buildsPerCharge }: RateLimiters) {
  return (reference: Address): ReturnType<ChargeBudget> => {
    const decision = buildsPerCharge.take(reference);
    if (decision.ok) return decision;
    return {
      ok: false,
      retryAfter: retryAfterSeconds(decision.retryAfterMs),
    };
  };
}

export type SponsorBudget = () =>
  | { ok: true }
  | { ok: false; retryAfter: number };

/**
 * The global budget of sponsored payments (every one costs the fee payer's
 * SOL), for the service to spend once every cheaper check has passed: the
 * `rateLimit` macro runs before the handler even reads the charge, so a 403,
 * 404 or 409 would drain it for everybody without sponsoring anything.
 */
export function createSponsorBudget({
  sponsoredPayments,
}: RateLimiters): SponsorBudget {
  return () => {
    const decision = sponsoredPayments.take("all");
    if (decision.ok) return decision;
    return {
      ok: false,
      retryAfter: retryAfterSeconds(decision.retryAfterMs),
    };
  };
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
          } else if (RATE_LIMITS[name].per === "charge") {
            const reference = chargeReference(context);
            if (reference === undefined) continue;
            key = reference;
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
