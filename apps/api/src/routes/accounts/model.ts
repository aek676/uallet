import { t, type UnwrapSchema } from "elysia";

import { EMAIL_CODE_LENGTH } from "@repo/accounts/email-code";
import { LOCALES } from "@repo/i18n/locales";
import {
  MAX_AUTHENTICATOR_DATA,
  MAX_CLIENT_DATA_JSON,
} from "@repo/payments/webauthn";

import { errorResponse } from "#/plugins/error-responses";

/** RFC 5321's longest address: the service checks the rest. */
const email = t.String({ maxLength: 254 });

const code = t.String({ pattern: `^[0-9]{${EMAIL_CODE_LENGTH}}$` });

const locale = t.UnionEnum(LOCALES, { default: undefined });

/** Base64url without padding, of `min` to `max` bytes. */
const base64Url = (min: number, max = min) =>
  t.String({
    minLength: Math.ceil((min * 4) / 3),
    maxLength: Math.ceil((max * 4) / 3),
    pattern: "^[A-Za-z0-9_-]+$",
  });

/** A slot in decimal: at most 19 digits, so it fits in the `u64` signed. */
const slot = t.String({ pattern: "^(0|[1-9][0-9]{0,18})$" });

// WebAuthn's limit.
const credentialId = base64Url(1, 1023);

/** A passkey's answer, as `readPasskeyAssertion` gives it. */
const assertion = t.Object({
  authenticatorData: base64Url(1, MAX_AUTHENTICATOR_DATA),
  clientDataJson: base64Url(1, MAX_CLIENT_DATA_JSON),
  // `r` then `s`, with the low `s`.
  signature: base64Url(64),
});

export const AccountsModel = {
  codeBody: t.Object({ email, locale }),
  codeResponse: t.Object({ expiresAt: t.String() }),
  codeInvalid: errorResponse(["invalid_body", "invalid_email"]),
  codeUnavailable: errorResponse(["email_unavailable"]),
  checkBody: t.Object({ email, code }),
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
  assertion,
  walletBody: t.Object({
    credentialId,
    publicKey: base64Url(33),
    slot,
    assertion,
  }),
  walletCreated: t.Object({ address: t.String() }),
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
  challenge: t.Object({ nonce: t.String(), expiresAt: t.String() }),
  sessionBody: t.Object({ credentialId, nonce: base64Url(32), assertion }),
  session: t.Object({ address: t.String(), email: t.String() }),
  sessionClosed: t.Object({ ok: t.Literal(true) }),
  deletionBody: t.Object({ nonce: base64Url(32), assertion }),
  deleted: t.Object({ ok: t.Literal(true) }),
  deletionInvalid: errorResponse([
    "invalid_body",
    "invalid_signature",
    "challenge_expired",
  ]),
  deletionConflict: errorResponse(["no_wallet", "balance_not_zero"]),
  loginInvalid: errorResponse([
    "invalid_body",
    "invalid_signature",
    "challenge_expired",
  ]),
  unknownPasskey: errorResponse(["unknown_passkey"]),
  noWallet: errorResponse(["no_wallet"]),
  invalidSession: errorResponse(["invalid_session"]),
};

export type AccountsModel = {
  [k in keyof typeof AccountsModel]: UnwrapSchema<(typeof AccountsModel)[k]>;
};
