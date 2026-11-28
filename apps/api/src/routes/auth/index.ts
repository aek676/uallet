import { isAddress } from "@solana/kit";
import { Elysia } from "elysia";

import { bearerToken } from "#/lib/bearer";
import type { FindMerchant } from "#/lib/merchant-lookup";
import type { SessionTokens } from "#/lib/session-token";
import { errorResponses } from "#/plugins/error-responses";
import { requestLogging } from "#/plugins/request-logging";
import type { SessionAuth } from "#/plugins/session-auth";
import { AuthModel } from "#/routes/auth/model";
import type { VerifyIdToken } from "#/routes/auth/service";

export type AuthRoutesDeps = {
  verifyIdToken: VerifyIdToken;
  sessions: SessionTokens<"wallet">;
  merchantSessions: SessionTokens<"merchant">;
  findMerchant: FindMerchant;
  sessionAuth: SessionAuth;
};

export function authRoutes({
  verifyIdToken,
  sessions,
  merchantSessions,
  findMerchant,
  sessionAuth,
}: AuthRoutesDeps) {
  /**
   * Who the identity token says the caller is, if it's `claimed`. Both apps
   * log in with the same Web3Auth project, so both session routes check
   * the same way; this is what a smart wallet would replace.
   */
  async function identify(authorization: string | undefined, claimed: string) {
    if (!isAddress(claimed)) {
      return { ok: false, status: 400, error: "invalid_body" } as const;
    }
    const idToken = bearerToken(authorization);
    if (idToken === undefined) {
      return { ok: false, status: 401, error: "invalid_token" } as const;
    }
    const result = await verifyIdToken(idToken, claimed);
    return result.ok
      ? result
      : ({ ok: false, status: 401, error: result.error } as const);
  }

  return new Elysia({ prefix: "/auth" })
    .use(requestLogging)
    .use(errorResponses)
    .use(sessionAuth)
    .post(
      "/session",
      async ({ body, headers, log, status }) => {
        const identity = await identify(headers["authorization"], body.address);
        if (!identity.ok) {
          return identity.status === 400
            ? status(400, { error: identity.error })
            : status(401, { error: identity.error });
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
        body: AuthModel.sessionBody,
        response: {
          200: AuthModel.sessionResponse,
          400: AuthModel.sessionInvalid,
          401: AuthModel.sessionUnauthorized,
        },
      },
    )
    .post(
      "/merchant-session",
      async ({ body, headers, log, status }) => {
        const identity = await identify(headers["authorization"], body.address);
        if (!identity.ok) {
          return identity.status === 400
            ? status(400, { error: identity.error })
            : status(401, { error: identity.error });
        }
        const { address, walletType } = identity;

        // Fresh: a merchant registered a second ago gets in at once.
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
        body: AuthModel.sessionBody,
        response: {
          200: AuthModel.sessionResponse,
          400: AuthModel.sessionInvalid,
          401: AuthModel.sessionUnauthorized,
          403: AuthModel.merchantSessionForbidden,
          503: AuthModel.merchantSessionUnavailable,
        },
      },
    )
    .get("/me", ({ address }) => ({ address }), {
      auth: true,
      response: {
        200: AuthModel.meResponse,
        401: AuthModel.meUnauthorized,
      },
    });
}
