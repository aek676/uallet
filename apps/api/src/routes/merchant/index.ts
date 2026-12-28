import { Elysia } from "elysia";

import { errorResponses } from "#/plugins/error-responses";
import type { MerchantAuth } from "#/plugins/merchant-auth";
import { requestLogging } from "#/plugins/request-logging";
import { MerchantModel } from "#/routes/merchant/model";

export type MerchantRoutesDeps = {
  merchantAuth: MerchantAuth;
};

export function merchantRoutes({ merchantAuth }: MerchantRoutesDeps) {
  return new Elysia({ prefix: "/merchant" })
    .use(requestLogging)
    .use(errorResponses)
    .use(merchantAuth)
    .get(
      "/me",
      ({ merchant }) => ({ name: merchant.name, address: merchant.address }),
      {
        merchantAuth: true,
        response: {
          200: MerchantModel.meResponse,
          401: MerchantModel.meUnauthorized,
          403: MerchantModel.meForbidden,
          503: MerchantModel.meUnavailable,
        },
      },
    );
}
