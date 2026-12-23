import { t, type UnwrapSchema } from "elysia";

import { LOCALES } from "@repo/i18n/locales";

import { errorResponse } from "#/plugins/error-responses";

/** RFC 5321's longest address: the service checks the rest. */
const email = t.String({ maxLength: 254 });

const locale = t.UnionEnum(LOCALES, { default: undefined });

/** Base64url without padding, of at most `max` characters. */
const base64Url = (min: number, max: number) =>
  t.String({ minLength: min, maxLength: max, pattern: "^[A-Za-z0-9_-]+$" });

/** A slot in decimal: at most 19 digits, so it fits in the `u64` signed. */
const slot = t.String({ pattern: "^(0|[1-9][0-9]{0,18})$" });

export const AccountsModel = {
  codeBody: t.Object({ email, locale }),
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
  wallet: t.Object({ config: t.String(), feePayer: t.String(), slot }),
  walletBody: t.Object({
    // 1 to 1023 bytes.
    credentialId: base64Url(2, 1364),
    // 33 bytes.
    publicKey: base64Url(44, 44),
    slot,
    assertion: t.Object({
      // Swig's limits: at most 195 and 1024 bytes.
      authenticatorData: base64Url(2, 260),
      clientDataJson: base64Url(2, 1366),
      // 64 bytes: `r` then `s`, with the low `s`.
      signature: base64Url(86, 86),
    }),
  }),
  walletSession: t.Object({
    token: t.String(),
    expiresAt: t.String(),
    address: t.String(),
  }),
  walletInvalid: errorResponse([
    "invalid_body",
    "invalid_passkey",
    "invalid_signature",
    "signature_expired",
  ]),
  invalidProof: errorResponse(["invalid_proof"]),
  walletExists: errorResponse(["wallet_exists"]),
  walletConflict: errorResponse(["wallet_exists", "passkey_in_use"]),
  walletLimited: errorResponse(["rate_limited", "daily_limit_reached"]),
  walletUnavailable: errorResponse(["rpc_unavailable"]),
  creationUnavailable: errorResponse([
    "rpc_unavailable",
    "sponsor_unavailable",
    "not_confirmed",
  ]),
};

export type AccountsModel = {
  [k in keyof typeof AccountsModel]: UnwrapSchema<(typeof AccountsModel)[k]>;
};
