import { isApiError } from "@repo/api-client/errors";

import { formatWait } from "#/features/sign-up/utils/format-wait";
import { PasskeyError } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";

function codeOf(error: unknown): string | undefined {
  return isApiError(error) ? error.code : undefined;
}

/** What any request can fail with. */
function requestErrorText(error: unknown): string {
  if (!isApiError(error)) return m.wallet_sign_up_failed();
  if (error.status === undefined) return m.wallet_sign_up_offline();
  if (error.code !== "rate_limited") return m.wallet_sign_up_failed();
  return error.retryAfterMs === undefined
    ? m.wallet_sign_up_rate_limited()
    : m.wallet_sign_up_rate_limited_for({
        time: formatWait(error.retryAfterMs),
      });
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
    ? m.wallet_sign_up_offline()
    : m.wallet_sign_up_not_confirmed();
}

export type PasskeyMessage = {
  text: string;
  /** Closing the prompt is a choice: not shown as an error. */
  isError: boolean;
};

/** Creating a passkey or signing with it. */
export function passkeyMessage(error: unknown): PasskeyMessage {
  const problem = error instanceof PasskeyError ? error.problem : "failed";
  switch (problem) {
    case "cancelled":
      return { text: m.wallet_sign_up_passkey_cancelled(), isError: false };
    case "unsupported":
      return { text: m.wallet_sign_up_passkey_unsupported(), isError: true };
    default:
      return { text: m.wallet_sign_up_passkey_failed(), isError: true };
  }
}
