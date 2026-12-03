import { Elysia } from "elysia";

import { errorResponses } from "#/plugins/error-responses";
import type { MerchantAuth } from "#/plugins/merchant-auth";
import type { RateLimitPlugin } from "#/plugins/rate-limit";
import { requestLogging } from "#/plugins/request-logging";
import { ChargesModel } from "#/routes/charges/model";
import type { ChargesService } from "#/routes/charges/service";

export type ChargesRoutesDeps = {
  charges: ChargesService;
  merchantAuth: MerchantAuth;
  rateLimit: RateLimitPlugin;
};

export function chargesRoutes({
  charges,
  merchantAuth,
  rateLimit,
}: ChargesRoutesDeps) {
  return new Elysia({ prefix: "/charges" })
    .use(requestLogging)
    .use(errorResponses)
    .use(merchantAuth)
    .use(rateLimit)
    .post(
      "/",
      async ({ merchant, body, log, status }) => {
        const result = await charges.create(merchant, body);
        if (!result.ok) {
          log.info(
            { address: merchant.address, reason: result.reason },
            "Invalid charge",
          );
          return status(400, { error: result.error });
        }
        const { charge } = result;
        log.info(
          {
            address: merchant.address,
            reference: charge.reference,
            amount: charge.amount,
          },
          "Charge created",
        );
        return {
          reference: charge.reference,
          link: charge.link,
          expiresAt: charge.expiresAt,
        };
      },
      {
        merchantAuth: true,
        rateLimit: ["charges"],
        body: ChargesModel.createBody,
        response: {
          200: ChargesModel.createResponse,
          400: ChargesModel.createInvalid,
          401: ChargesModel.unauthorized,
          403: ChargesModel.forbidden,
          429: ChargesModel.rateLimited,
          503: ChargesModel.unavailable,
        },
      },
    )
    .get(
      "/:reference",
      async ({ merchant, params, status }) => {
        const result = await charges.get(merchant, params.reference);
        if (!result.ok) return status(404, { error: result.error });
        return result.charge;
      },
      {
        merchantAuth: true,
        params: ChargesModel.params,
        response: {
          200: ChargesModel.charge,
          401: ChargesModel.unauthorized,
          403: ChargesModel.forbidden,
          404: ChargesModel.notFound,
          503: ChargesModel.unavailable,
        },
      },
    )
    .post(
      "/:reference/cancel",
      async ({ merchant, params, log, status }) => {
        const result = await charges.cancel(merchant, params.reference);
        if (!result.ok) {
          switch (result.error) {
            case "charge_not_found":
              return status(404, { error: result.error });
            case "charge_not_cancellable":
              return status(409, {
                error: result.error,
                status: result.status,
              });
          }
        }
        log.info(
          { address: merchant.address, reference: result.charge.reference },
          "Charge cancelled",
        );
        return result.charge;
      },
      {
        merchantAuth: true,
        params: ChargesModel.params,
        response: {
          200: ChargesModel.charge,
          401: ChargesModel.unauthorized,
          403: ChargesModel.forbidden,
          404: ChargesModel.notFound,
          409: ChargesModel.notCancellable,
          503: ChargesModel.unavailable,
        },
      },
    );
}
