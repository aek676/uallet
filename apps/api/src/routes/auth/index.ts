import { isAddress } from "@solana/kit";
import { Elysia } from "elysia";

import { bearerToken } from "#/lib/bearer";
import type { FindMerchant } from "#/lib/merchant-lookup";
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
};

export function authRoutes({
  verifyIdToken,
  sessions,
  merchantSessions,
  findMerchant,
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
      async ({ identity, log }) => {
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
        },
      },
    )
    .post(
      "/merchant-session",
      async ({ identity: { address, walletType }, log, status }) => {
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
          503: AuthModel.merchantSessionUnavailable,
        },
      },
    );
}
