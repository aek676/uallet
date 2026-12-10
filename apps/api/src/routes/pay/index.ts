import { isAddress, isSignature } from "@solana/kit";
import { Elysia } from "elysia";

import { errorResponses } from "#/plugins/error-responses";
import type { ChargeBudget, RateLimitPlugin } from "#/plugins/rate-limit";
import { requestLogging } from "#/plugins/request-logging";
import type { SessionAuth } from "#/plugins/session-auth";
import { PayModel } from "#/routes/pay/model";
import type {
  BuildStoredPayment,
  ReadCharge,
  ReportedCharge,
  ReportPayment,
} from "#/routes/pay/service";

export type PayRoutesDeps = {
  buildStoredPayment: BuildStoredPayment;
  readCharge: ReadCharge;
  reportPayment: ReportPayment;
  sessionAuth: SessionAuth;
  rateLimit: RateLimitPlugin;
  chargeBudget: ChargeBudget;
};

/**
 * Field by field, not by relying on the response schema to strip: the charge
 * comes with the merchant's settlement (`paidSignature`, `paidAt`), and a
 * wallet that merely knows the reference must not learn which transaction paid.
 */
function toPaymentReport(charge: ReportedCharge): PayModel["paymentReport"] {
  return {
    reference: charge.reference,
    amount: charge.amount,
    mint: charge.mint,
    ...(charge.concept === undefined ? {} : { concept: charge.concept }),
    status: charge.status,
    createdAt: charge.createdAt,
    expiresAt: charge.expiresAt,
    link: charge.link,
  };
}

export function payRoutes({
  buildStoredPayment,
  readCharge,
  reportPayment,
  sessionAuth,
  rateLimit,
  chargeBudget,
}: PayRoutesDeps) {
  return new Elysia()
    .use(requestLogging)
    .use(errorResponses)
    .use(sessionAuth)
    .use(rateLimit)
    .get(
      "/pay/:reference",
      async ({ params, log, status }) => {
        const result = await readCharge(params.reference);
        if (!result.ok) return status(404, { error: result.error });

        if (!result.lookup.ok) {
          switch (result.lookup.error) {
            case "not_a_merchant":
              log.warn(
                {
                  merchant: result.charge.recipient,
                  reason: result.lookup.reason,
                },
                "The charge's merchant isn't registered",
              );
              break;
            case "rpc_unavailable":
              log.warn(
                { merchant: result.charge.recipient, err: result.lookup.cause },
                "Couldn't read the merchant registry",
              );
              break;
          }
        }
        return result.charge;
      },
      {
        auth: true,
        rateLimit: ["readCharge"],
        params: PayModel.chargeParams,
        response: {
          200: PayModel.charge,
          401: PayModel.payUnauthorized,
          404: PayModel.chargeNotFound,
          429: PayModel.payRateLimited,
        },
      },
    )
    .post(
      "/pay/:reference",
      async ({ address, params, body, log, set, status }) => {
        if (!isAddress(body.account)) {
          return status(400, { error: "invalid_body" as const });
        }

        if (body.account !== address) {
          log.warn({ address, account: body.account }, "Account mismatch");
          return status(403, { error: "account_mismatch" as const });
        }

        // Spent here, not by the `rateLimit` macro: the macro runs before the
        // payer check above, so a 403 would spend it for every payer of the
        // charge. A reference that isn't an address spends nothing: it 404s.
        if (isAddress(params.reference)) {
          const budget = chargeBudget(params.reference);
          if (!budget.ok) {
            set.headers["retry-after"] = String(budget.retryAfter);
            log.warn(
              {
                address,
                limit: "buildsPerCharge",
                retryAfter: budget.retryAfter,
              },
              "Rate limited",
            );
            return status(429, { error: "rate_limited" as const });
          }
        }

        const result = await buildStoredPayment(address, params.reference);
        if (!result.ok) {
          switch (result.error) {
            case "charge_not_found":
              return status(404, { error: result.error });
            case "charge_not_payable":
              log.info(
                {
                  address,
                  reference: params.reference,
                  status: result.status,
                },
                "Charge not payable",
              );
              return status(409, {
                error: result.error,
                status: result.status,
              });
            case "invalid_charge":
              log.info({ address, reason: result.reason }, "Invalid charge");
              return status(400, { error: result.error });
            case "rpc_unavailable":
              log.warn(
                { address, err: result.cause },
                result.operation === "registry"
                  ? "Couldn't read the merchant registry"
                  : "Couldn't read the latest blockhash",
              );
              return status(503, { error: result.error });
            case "merchant_not_registered":
              log.warn(
                { merchant: result.merchant, reason: result.reason },
                "The charge's merchant isn't registered",
              );
              return status(409, { error: result.error });
            case "rate_limited":
              set.headers["retry-after"] = String(result.retryAfter);
              log.warn(
                {
                  address,
                  limit: "sponsoredPayments",
                  retryAfter: result.retryAfter,
                },
                "Rate limited",
              );
              return status(429, { error: result.error });
            case "sponsor_unavailable":
              if (result.reason === "check_failed") {
                log.error(
                  { address, problem: result.problem },
                  "Refused to sign a payment that failed the sponsoring check",
                );
              } else {
                log.error(
                  { address, err: result.cause },
                  "The fee payer couldn't sign the payment",
                );
              }
              return status(503, { error: result.error });
          }
        }

        log.info(
          {
            address,
            recipient: result.request.recipient,
            amount: result.request.amount.toString(),
            reference: result.request.reference,
            feePayer: result.feePayer,
          },
          "Payment sponsored",
        );
        return {
          transaction: result.transaction,
          lastValidBlockHeight: result.lastValidBlockHeight,
        };
      },
      {
        auth: true,
        rateLimit: ["payCharge"],
        params: PayModel.chargeParams,
        body: PayModel.payBody,
        response: {
          200: PayModel.payResponse,
          400: PayModel.storedInvalid,
          401: PayModel.payUnauthorized,
          403: PayModel.payForbidden,
          404: PayModel.chargeNotFound,
          409: PayModel.payConflict,
          429: PayModel.payRateLimited,
          503: PayModel.sponsoredUnavailable,
        },
      },
    )
    .post(
      "/pay/:reference/payment",
      async ({ address, params, body, log, status }) => {
        if (!isSignature(body.signature)) {
          return status(400, { error: "invalid_body" as const });
        }

        const result = await reportPayment(params.reference, body.signature);
        if (!result.ok) {
          switch (result.error) {
            case "charge_not_found":
              return status(404, { error: result.error });
            case "payment_pays_another_charge":
              log.info(
                { address, reference: params.reference },
                "Reported payment pays another charge",
              );
              return status(409, { error: result.error });
            case "rpc_unavailable":
              log.warn(
                { address, err: result.cause },
                "Couldn't read the transaction",
              );
              return status(503, { error: result.error });
          }
        }

        switch (result.outcome) {
          case "marked_paid":
            log.info(
              { address, reference: result.charge.reference },
              "Charge paid",
            );
            break;
          case "already_paid":
            log.info(
              { address, reference: result.charge.reference },
              "Payment reported for an already paid charge",
            );
            break;
          case "not_the_payment":
            log.info(
              {
                address,
                reference: result.charge.reference,
                reason: result.reason,
              },
              "Reported payment doesn't pay the charge",
            );
            break;
        }
        return toPaymentReport(result.charge);
      },
      {
        auth: true,
        rateLimit: ["reportPayment"],
        params: PayModel.chargeParams,
        body: PayModel.paymentBody,
        response: {
          200: PayModel.paymentReport,
          400: PayModel.paymentInvalid,
          401: PayModel.payUnauthorized,
          404: PayModel.chargeNotFound,
          409: PayModel.paymentConflict,
          429: PayModel.payRateLimited,
          503: PayModel.payUnavailable,
        },
      },
    );
}
