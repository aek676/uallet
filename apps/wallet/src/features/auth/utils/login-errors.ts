import { isApiError } from "@repo/api-client/errors";

import { PasskeyError } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";
import { type PasskeyMessage, passkeyMessage } from "#/utils/passkey-message";
import { requestErrorText } from "#/utils/request-error-text";

/**
 * Whether the same signed body can be sent again: no answer, or one that
 * doesn't use up the nonce.
 */
export function keepsSignedBody(error: unknown): boolean {
  return (
    isApiError(error) &&
    (error.status === undefined || error.status === 429 || error.status >= 500)
  );
}

/** Whether the nonce can't be signed again. */
export function needsNewNonce(error: unknown): boolean {
  // `loginChallenge` refused it.
  if (error instanceof RangeError) return true;
  return (
    isApiError(error) &&
    (error.code === "challenge_expired" ||
      error.code === "invalid_body" ||
      error.code === "invalid_signature")
  );
}

/** Why the login didn't happen. */
export function loginMessage(error: unknown): PasskeyMessage {
  if (error instanceof PasskeyError) {
    // The browser says the same when there's no passkey on the device.
    if (error.problem === "cancelled") {
      return { text: m.wallet_login_cancelled(), isError: false };
    }
    return error.problem === "unsupported"
      ? { text: m.wallet_login_unsupported(), isError: true }
      : passkeyMessage(error);
  }
  const code = isApiError(error) ? error.code : undefined;
  switch (code) {
    case "challenge_expired":
    case "invalid_body":
      return { text: m.wallet_login_expired(), isError: true };
    case "invalid_signature":
      return { text: m.wallet_login_replaced_passkey(), isError: true };
    case "unknown_passkey":
      return { text: m.wallet_login_unknown_passkey(), isError: true };
    case "no_wallet":
      return { text: m.wallet_login_no_wallet(), isError: true };
    default:
      return { text: requestErrorText(error), isError: true };
  }
}
