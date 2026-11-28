import { t, type UnwrapSchema } from "elysia";

import { errorResponse } from "#/plugins/error-responses";

export const WalletModel = {
  meResponse: t.Object({ address: t.String() }),
  meUnauthorized: errorResponse(["invalid_session"]),
};

export type WalletModel = {
  [k in keyof typeof WalletModel]: UnwrapSchema<(typeof WalletModel)[k]>;
};
