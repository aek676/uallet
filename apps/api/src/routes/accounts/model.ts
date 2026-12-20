import { t, type UnwrapSchema } from "elysia";

import { errorResponse } from "#/plugins/error-responses";

/** RFC 5321's longest address: the service checks the rest. */
const email = t.String({ maxLength: 254 });

export const AccountsModel = {
  codeBody: t.Object({ email }),
  codeResponse: t.Object({ expiresAt: t.String() }),
  codeInvalid: errorResponse(["invalid_body", "invalid_email"]),
  codeUnavailable: errorResponse(["email_unavailable"]),
  checkBody: t.Object({ email, code: t.String({ pattern: "^[0-9]{6}$" }) }),
  checkResponse: t.Object({ token: t.String(), expiresAt: t.String() }),
  checkInvalid: errorResponse([
    "invalid_body",
    "invalid_email",
    "wrong_code",
    "code_expired",
    "code_out_of_checks",
  ]),
  rateLimited: errorResponse(["rate_limited"]),
};

export type AccountsModel = {
  [k in keyof typeof AccountsModel]: UnwrapSchema<(typeof AccountsModel)[k]>;
};
