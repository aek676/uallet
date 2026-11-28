import { isAddress } from "@solana/kit";
import { Elysia } from "elysia";

import { bearerToken } from "#/lib/bearer";
import type { FindMerchant } from "#/lib/merchant-lookup";
import type { SessionTokens } from "#/lib/session-token";
import { errorResponses } from "#/plugins/error-responses";
import type { RateLimitPlugin } from "#/plugins/rate-limit";
import { requestLogging } from "#/plugins/request-logging";
import { AuthModel } from "#/routes/auth/model";
import type { VerifyIdToken } from "#/routes/auth/service";

export type AuthRoutesDeps = {
  verifyIdToken: VerifyIdToken;
  sessions: SessionTokens<"wallet">;
  merchantSessions: SessionTokens<"merchant">;
  findMerchant: FindMerchant;
  rateLimit: RateLimitPlugin;
};

export function authRoutes({
  verifyIdToken,
  sessions,
  merchantSessions,
  findMerchant,
  rateLimit,
}: AuthRoutesDeps) {
  return new Elysia({ prefix: "/auth" })
    .use(requestLogging)
    .use(errorResponses)
    .use(rateLimit)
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
        return { address, walletType };
      },
    })
    .post(
      "/session",
      async ({ address, walletType, log }) => {
        const session = await sessions.sign(address);
        log.info({ address, walletType }, "Session created");
        return {
          token: session.token,
          expiresAt: session.expiresAt.toISOString(),
        };
      },
      {
        identity: true,
        rateLimit: ["session"],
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
      async ({ address, walletType, log, status }) => {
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
        rateLimit: ["merchantSession", "registryReads"],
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
