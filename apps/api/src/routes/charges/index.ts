import { isAddress, isSignature } from "@solana/kit";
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
      "/",
      async ({ merchant, query, status }) => {
        const { before, ...filter } = query;
        if (before !== undefined && !isAddress(before)) {
          return status(400, { error: "invalid_query" as const });
        }
        return charges.list(merchant, { ...filter, before });
      },
      {
        merchantAuth: true,
        query: ChargesModel.listQuery,
        response: {
          200: ChargesModel.list,
          400: ChargesModel.queryInvalid,
          401: ChargesModel.unauthorized,
          403: ChargesModel.forbidden,
          503: ChargesModel.unavailable,
        },
      },
    )
    .get(
      "/totals",
      ({ merchant, query }) => charges.totals(merchant, query.from),
      {
        merchantAuth: true,
        query: ChargesModel.totalsQuery,
        response: {
          200: ChargesModel.totals,
          400: ChargesModel.queryInvalid,
          401: ChargesModel.unauthorized,
          403: ChargesModel.forbidden,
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
    )
    .post(
      "/:reference/payment",
      async ({ merchant, params, body, log, status }) => {
        if (!isSignature(body.signature)) {
          return status(400, { error: "invalid_body" as const });
        }

        // Another merchant's charge is 404, like every route under /charges.
        const owned = await charges.get(merchant, params.reference);
        if (!owned.ok) return status(404, { error: owned.error });

        const result = await charges.reportPayment(
          params.reference,
          body.signature,
        );
        if (!result.ok) {
          switch (result.error) {
            case "charge_not_found":
              return status(404, { error: result.error });
            case "payment_pays_another_charge":
              log.info(
                {
                  address: merchant.address,
                  reference: params.reference,
                },
                "Reported payment pays another charge",
              );
              return status(409, { error: result.error });
            case "rpc_unavailable":
              log.warn(
                { address: merchant.address, err: result.cause },
                "Couldn't read the transaction",
              );
              return status(503, { error: result.error });
          }
        }

        switch (result.outcome) {
          case "marked_paid":
            log.info(
              { address: merchant.address, reference: result.charge.reference },
              "Charge paid",
            );
            break;
          case "already_paid":
            log.info(
              { address: merchant.address, reference: result.charge.reference },
              "Payment reported for an already paid charge",
            );
            break;
          case "not_the_payment":
            log.info(
              {
                address: merchant.address,
                reference: result.charge.reference,
                reason: result.reason,
              },
              "Reported payment doesn't pay the charge",
            );
            break;
        }
        return result.charge;
      },
      {
        merchantAuth: true,
        rateLimit: ["reportPayment"],
        params: ChargesModel.params,
        body: ChargesModel.paymentBody,
        response: {
          200: ChargesModel.charge,
          400: ChargesModel.paymentInvalid,
          401: ChargesModel.unauthorized,
          403: ChargesModel.forbidden,
          404: ChargesModel.notFound,
          409: ChargesModel.paymentConflict,
          429: ChargesModel.rateLimited,
          503: ChargesModel.unavailable,
        },
      },
    );
}
