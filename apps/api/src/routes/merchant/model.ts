import { t, type UnwrapSchema } from "elysia";

import { errorResponse } from "#/plugins/error-responses";

export const MerchantModel = {
  meResponse: t.Object({ name: t.String(), address: t.String() }),
  meUnauthorized: errorResponse(["invalid_session"]),
  meForbidden: errorResponse(["not_a_merchant"]),
  meUnavailable: errorResponse(["rpc_unavailable"]),
};

export type MerchantModel = {
  [k in keyof typeof MerchantModel]: UnwrapSchema<(typeof MerchantModel)[k]>;
};
