import { Elysia } from "elysia";

import type { MerchantAuth } from "#/plugins/merchant-auth";
import { MerchantModel } from "#/routes/merchant/model";

export type MerchantRoutesDeps = {
  merchantAuth: MerchantAuth;
};

/** Routes for a logged-in merchant (`merchantAuth`). */
export function merchantRoutes({ merchantAuth }: MerchantRoutesDeps) {
  return new Elysia({ prefix: "/merchant" })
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
