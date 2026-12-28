import { isApiError } from "@repo/api-client/errors";

import { m } from "#/paraglide/messages.js";
import { requestErrorText } from "#/utils/request-error-text";

function codeOf(error: unknown): string | undefined {
  return isApiError(error) ? error.code : undefined;
}

/** `POST /accounts/email-codes`. */
export function sendCodeErrorText(error: unknown): string {
  switch (codeOf(error)) {
    case "invalid_email":
      return m.email_invalid();
    case "email_unavailable":
      return m.wallet_sign_up_email_unavailable();
    default:
      return requestErrorText(error);
  }
}

/** `POST /accounts/email-codes/check`. */
export function checkCodeErrorText(error: unknown): string {
  switch (codeOf(error)) {
    case "wrong_code":
      return m.wallet_sign_up_wrong_code();
    case "code_expired":
      return m.wallet_sign_up_code_expired();
    case "code_out_of_checks":
      return m.wallet_sign_up_code_out_of_checks();
    default:
      return requestErrorText(error);
  }
}

/** `GET /accounts/wallet`, when it doesn't end the step. */
export function preparationErrorText(error: unknown): string {
  return requestErrorText(error);
}

/** What `POST /accounts/wallet` failing means for the sign-up. */
export type CreationFailure =
  /** The same body can be sent again, without the passkey. */
  | { kind: "retry" }
  | { kind: "sign-again" }
  | { kind: "new-passkey" }
  | { kind: "new-code" }
  | { kind: "wallet-exists" }
  | { kind: "daily-limit" };

export function creationFailureOf(error: unknown): CreationFailure {
  // No response, or one without a code: the wallet may have been created.
  if (!isApiError(error)) return { kind: "retry" };
  if (error.status === 401) return { kind: "new-code" };
  switch (error.code) {
    case "wallet_exists":
      return { kind: "wallet-exists" };
    case "daily_limit_reached":
      return { kind: "daily-limit" };
    case "invalid_passkey":
    case "passkey_in_use":
      return { kind: "new-passkey" };
    case "signature_expired":
    case "invalid_signature":
    case "invalid_body":
      return { kind: "sign-again" };
    default:
      return { kind: "retry" };
  }
}

/** Why sending the same body again is offered. */
export function retryErrorText(error: unknown): string {
  if (isApiError(error) && error.code === "rate_limited") {
    return requestErrorText(error);
  }
  return isApiError(error) && error.status === undefined
    ? m.wallet_request_offline()
    : m.wallet_sign_up_not_confirmed();
}
