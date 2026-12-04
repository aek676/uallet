import { t, type UnwrapSchema } from "elysia";

import { errorResponse } from "#/plugins/error-responses";

export const PayModel = {
  payQuery: t.Object({
    recipient: t.String(),
    amount: t.String(),
    "spl-token": t.String(),
    reference: t.Array(t.String(), { minItems: 1 }),
    label: t.Optional(t.String()),
    message: t.Optional(t.String()),
  }),
  payBody: t.Object({ account: t.String() }),
  payResponse: t.Object({ transaction: t.String() }),
  payInvalid: errorResponse([
    "invalid_body",
    "invalid_query",
    "invalid_charge",
  ]),
  payUnauthorized: errorResponse(["invalid_session"]),
  payForbidden: errorResponse(["account_mismatch"]),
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
