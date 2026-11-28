import { isAddress } from "@solana/kit";
import { Elysia } from "elysia";

import { bearerToken } from "#/lib/bearer";
import type { FindMerchant } from "#/lib/merchant-lookup";
import { type RateLimiter, retryAfterSeconds } from "#/lib/rate-limit";
import type { SessionTokens } from "#/lib/session-token";
import { errorResponses } from "#/plugins/error-responses";
import { requestLogging } from "#/plugins/request-logging";
import { AuthModel } from "#/routes/auth/model";
import type { VerifyIdToken } from "#/routes/auth/service";

export type AuthRoutesDeps = {
  verifyIdToken: VerifyIdToken;
  sessions: SessionTokens<"wallet">;
  merchantSessions: SessionTokens<"merchant">;
  findMerchant: FindMerchant;
  limits: {
    /** Wallet sessions per address. */
    session: RateLimiter;
    /** Merchant sessions per address. */
    merchantSession: RateLimiter;
    /** Fresh registry reads, all addresses together (key `"registry"`). */
    registryReads: RateLimiter;
  };
};

type RateLimitCheck = { limit: string; limiter: RateLimiter; key: string };

/** The first check whose limit is spent, and when to retry, if any. */
function firstRateLimited(checks: RateLimitCheck[]) {
  for (const { limit, limiter, key } of checks) {
    const decision = limiter.take(key);
    if (!decision.ok) {
      return { limit, retryAfter: retryAfterSeconds(decision.retryAfterMs) };
    }
  }
  return undefined;
}

export function authRoutes({
  verifyIdToken,
  sessions,
  merchantSessions,
  findMerchant,
  limits,
}: AuthRoutesDeps) {
  return new Elysia({ prefix: "/auth" })
    .use(requestLogging)
    .use(errorResponses)
    .macro("identity", {
      body: AuthModel.sessionBody,
      async resolve({ body, headers, status }) {
        if (!isAddress(body.address)) {
          return status(400, { error: "invalid_body" as const });
        }
        const idToken = bearerToken(headers["authorization"]);
        if (idToken === undefined) {
          return status(401, { error: "invalid_token" as const });
        }
        const result = await verifyIdToken(idToken, body.address);
        if (!result.ok) {
          return status(401, { error: result.error });
        }
        const { address, walletType } = result;
        return { identity: { address, walletType } };
      },
    })
    .post(
      "/session",
      async ({ identity, log, set, status }) => {
        const limited = firstRateLimited([
          { limit: "session", limiter: limits.session, key: identity.address },
        ]);
        if (limited !== undefined) {
          set.headers["retry-after"] = String(limited.retryAfter);
          log.warn({ address: identity.address, ...limited }, "Rate limited");
          return status(429, { error: "rate_limited" as const });
        }

        const session = await sessions.sign(identity.address);
        log.info(
          { address: identity.address, walletType: identity.walletType },
          "Session created",
        );
        return {
          token: session.token,
          expiresAt: session.expiresAt.toISOString(),
        };
      },
      {
        identity: true,
        response: {
          200: AuthModel.sessionResponse,
          400: AuthModel.sessionInvalid,
          401: AuthModel.sessionUnauthorized,
          429: AuthModel.sessionRateLimited,
        },
      },
    )
    .post(
      "/merchant-session",
      async ({ identity: { address, walletType }, log, set, status }) => {
        // Before the registry read, and only for a verified address: the
        // per-address limit first, so a refused address spends no global one.
        const limited = firstRateLimited([
          {
            limit: "merchant_session",
            limiter: limits.merchantSession,
            key: address,
          },
          {
            limit: "registry_reads",
            limiter: limits.registryReads,
            key: "registry",
          },
        ]);
        if (limited !== undefined) {
          set.headers["retry-after"] = String(limited.retryAfter);
          log.warn({ address, ...limited }, "Rate limited");
          return status(429, { error: "rate_limited" as const });
        }

        const lookup = await findMerchant(address, { fresh: true });
        if (!lookup.ok) {
          switch (lookup.error) {
            case "not_a_merchant":
              log.info({ address, reason: lookup.reason }, "Not a merchant");
              return status(403, { error: lookup.error });
            case "rpc_unavailable":
              log.warn(
                { address, err: lookup.cause },
                "Couldn't read the merchant registry",
              );
              return status(503, { error: lookup.error });
          }
        }

        const session = await merchantSessions.sign(address);
        log.info(
          { address, walletType, name: lookup.merchant.name },
          "Merchant session created",
        );
        return {
          token: session.token,
          expiresAt: session.expiresAt.toISOString(),
        };
      },
      {
        identity: true,
        response: {
          200: AuthModel.sessionResponse,
          400: AuthModel.sessionInvalid,
          401: AuthModel.sessionUnauthorized,
          403: AuthModel.merchantSessionForbidden,
          429: AuthModel.sessionRateLimited,
          503: AuthModel.merchantSessionUnavailable,
        },
      },
    );
}
