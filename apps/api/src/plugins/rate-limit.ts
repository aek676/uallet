import { type Address, isAddress } from "@solana/kit";
import { Elysia } from "elysia";

import { RATE_LIMITS, type RateLimitName } from "#/config/rate-limits";
import { type AccountNumber, isAccountNumber } from "#/lib/account-number";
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
    emailCodeResend: limiter("emailCodeResend"),
    emailCodesPerEmail: limiter("emailCodesPerEmail"),
    emailCodesSent: limiter("emailCodesSent"),
    emailCodeChecks: limiter("emailCodeChecks"),
    studentWallet: limiter("studentWallet"),
    challenges: limiter("challenges"),
    studentLogin: limiter("studentLogin"),
    studentSession: limiter("studentSession"),
    accountDeletion: limiter("accountDeletion"),
  };
}

function verifiedAddress(context: object): Address | undefined {
  if (!("address" in context)) return undefined;
  const { address } = context;
  return typeof address === "string" && isAddress(address)
    ? address
    : undefined;
}

function verifiedAccount(context: object): AccountNumber | undefined {
  if (!("account" in context)) return undefined;
  const { account } = context;
  return typeof account === "string" && isAccountNumber(account)
    ? account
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

export type Budget = () => { ok: true } | { ok: false; retryAfter: number };

export type EmailBudget = (
  emailKey: string,
) => { ok: true } | { ok: false; retryAfter: number };

function spend(
  limiters: readonly (readonly [RateLimiter, string])[],
): { ok: true } | { ok: false; retryAfter: number } {
  for (const [limiter, key] of limiters) {
    const decision = limiter.take(key);
    if (!decision.ok) {
      return {
        ok: false,
        retryAfter: retryAfterSeconds(decision.retryAfterMs),
      };
    }
  }
  return { ok: true };
}

/**
 * The budget of codes sent, for the service to spend once the email is a
 * valid one: per email (`emailKey`, never the email itself, which stays out of
 * memory) and for everybody. An exception to keying by a verified address:
 * there's none before the code.
 */
export function createEmailCodeBudget({
  emailCodeResend,
  emailCodesPerEmail,
  emailCodesSent,
}: RateLimiters): EmailBudget {
  return (emailKey) =>
    spend([
      [emailCodeResend, emailKey],
      [emailCodesPerEmail, emailKey],
      [emailCodesSent, "all"],
    ]);
}

/** The global budget of code checks: each one reads and writes a row. */
export function createEmailCodeCheckBudget({
  emailCodeChecks,
}: RateLimiters): Budget {
  return () => spend([[emailCodeChecks, "all"]]);
}

export type LoginBudget = (
  account: AccountNumber,
) => { ok: true } | { ok: false; retryAfter: number };

/**
 * The budget of logins of one account, for the service to spend once it knows
 * whose the passkey is: there's no verified account before that.
 */
export function createLoginBudget({ studentLogin }: RateLimiters): LoginBudget {
  return (account) => spend([[studentLogin, account]]);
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
          } else if (RATE_LIMITS[name].per === "account") {
            const account = verifiedAccount(context);
            if (account === undefined) {
              throw new Error(
                `The ${name} rate limit needs a verified account: use it with the emailProof or student macro`,
              );
            }
            // Never logged: the warning below only names the limit.
            key = account;
          } else if (RATE_LIMITS[name].per === "email") {
            throw new Error(
              `The ${name} rate limit is keyed by email: spend it in the service, with createEmailCodeBudget`,
            );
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
