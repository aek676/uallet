import { Elysia } from "elysia";

import { errorResponses } from "#/plugins/error-responses";
import { requestLogging } from "#/plugins/request-logging";
import type { SessionAuth } from "#/plugins/session-auth";
import { WalletModel } from "#/routes/wallet/model";

export type WalletRoutesDeps = {
  sessionAuth: SessionAuth;
};

export function walletRoutes({ sessionAuth }: WalletRoutesDeps) {
  return new Elysia({ prefix: "/wallet" })
    .use(requestLogging)
    .use(errorResponses)
    .use(sessionAuth)
    .get("/me", ({ address }) => ({ address }), {
      auth: true,
      response: {
        200: WalletModel.meResponse,
        401: WalletModel.meUnauthorized,
      },
    });
}
