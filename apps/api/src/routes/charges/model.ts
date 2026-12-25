import { t, type UnwrapSchema } from "elysia";

import { errorResponse } from "#/plugins/error-responses";

const STATUSES = ["pending", "paid", "cancelled", "expired"] as const;

/** Amounts are base units, as digits: JSON has no `bigint`. */
const baseUnits = t.String({ pattern: "^[0-9]{1,18}$" });

const charge = t.Object({
  reference: t.String(),
  amount: baseUnits,
  mint: t.String(),
  concept: t.Optional(t.String()),
  status: t.UnionEnum(STATUSES),
  createdAt: t.String(),
  expiresAt: t.String(),
  link: t.String(),
  paidSignature: t.Optional(t.String()),
  paidAt: t.Optional(t.String()),
});

export const ChargesModel = {
  params: t.Object({ reference: t.String() }),
  createBody: t.Object({
    amount: baseUnits,
    concept: t.Optional(t.String()),
  }),
  createResponse: t.Object({
    reference: t.String(),
    link: t.String(),
    expiresAt: t.String(),
  }),
  paymentBody: t.Object({ signature: t.String() }),
  charge,
  listQuery: t.Object({
    from: t.Date(),
    // `t.UnionEnum` defaults to its first value: without this, only pending.
    status: t.Optional(t.UnionEnum(STATUSES, { default: undefined })),
    before: t.Optional(t.String()),
  }),
  list: t.Object({
    charges: t.Array(charge),
    next: t.Optional(t.String()),
  }),
  totalsQuery: t.Object({ from: t.Date() }),
  totals: t.Object({
    // A sum, so not bounded like a single amount.
    received: t.String({ pattern: "^[0-9]+$" }),
    payments: t.Integer(),
  }),
  queryInvalid: errorResponse(["invalid_query"]),
  createInvalid: errorResponse([
    "invalid_body",
    "invalid_amount",
    "invalid_concept",
  ]),
  paymentInvalid: errorResponse(["invalid_body"]),
  paymentConflict: errorResponse(["payment_pays_another_charge"]),
  unauthorized: errorResponse(["invalid_session"]),
  forbidden: errorResponse(["not_a_merchant"]),
  notFound: errorResponse(["charge_not_found"]),
  notCancellable: t.Object({
    error: t.Literal("charge_not_cancellable"),
    status: t.UnionEnum(["paid", "cancelled", "expired"]),
  }),
  rateLimited: errorResponse(["rate_limited"]),
  unavailable: errorResponse(["rpc_unavailable"]),
};

export type ChargesModel = {
  [k in keyof typeof ChargesModel]: UnwrapSchema<(typeof ChargesModel)[k]>;
};
