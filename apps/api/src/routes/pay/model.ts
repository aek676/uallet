import { t, type UnwrapSchema } from "elysia";

import { errorResponse } from "#/plugins/error-responses";

export const PayModel = {
  payBody: t.Object({ account: t.String() }),
  payResponse: t.Object({ transaction: t.String() }),
  paymentBody: t.Object({ signature: t.String() }),
  payUnauthorized: errorResponse(["invalid_session"]),
  payForbidden: errorResponse(["account_mismatch"]),
  paymentInvalid: errorResponse(["invalid_body"]),
  paymentConflict: errorResponse(["payment_pays_another_charge"]),
  payRateLimited: errorResponse(["rate_limited"]),
  payUnavailable: errorResponse(["rpc_unavailable"]),
  chargeParams: t.Object({ reference: t.String() }),
  charge: t.Object({
    reference: t.String(),
    recipient: t.String(),
    amount: t.String({ pattern: "^[0-9]{1,18}$" }),
    splToken: t.String(),
    label: t.Optional(t.String()),
    message: t.Optional(t.String()),
    status: t.UnionEnum(["pending", "paid", "cancelled", "expired"]),
    expiresAt: t.String(),
  }),
  /**
   * What a wallet's report answers: the merchant's charge record without its
   * settlement (`paidSignature`, `paidAt`), which any session that knows the
   * reference could otherwise read without having paid.
   */
  paymentReport: t.Object({
    reference: t.String(),
    amount: t.String({ pattern: "^[0-9]{1,18}$" }),
    mint: t.String(),
    concept: t.Optional(t.String()),
    status: t.UnionEnum(["pending", "paid", "cancelled", "expired"]),
    createdAt: t.String(),
    expiresAt: t.String(),
    link: t.String(),
  }),
  storedInvalid: errorResponse(["invalid_body", "invalid_charge"]),
  chargeNotFound: errorResponse(["charge_not_found"]),
  chargeNotPayable: t.Object({
    error: t.Literal("charge_not_payable"),
    status: t.UnionEnum(["paid", "cancelled", "expired"]),
  }),
};

export type PayModel = {
  [k in keyof typeof PayModel]: UnwrapSchema<(typeof PayModel)[k]>;
};
