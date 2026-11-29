import { AUTH_CONNECTION, WalletLoginError } from "@web3auth/no-modal";

import type { LoginRequest } from "#/types";

/**
 * `WalletLoginError.popupClosed()`'s code: the user closed the login. Only
 * for `WalletLoginError`: `@web3auth/auth`'s own `LoginError` uses 5114 for
 * "Login failed".
 */
export const POPUP_CLOSED_CODE = 5114;

/**
 * How the SDK's errors say the user closed the login, when they come without
 * the code: `connectTo` rejects with the raw error the connector emitted, not
 * always the `WalletLoginError` it maps it to. Not just "closed": a
 * transport's "Stream closed" is a real failure.
 */
const CANCELLED_MESSAGE = /closed by the user|user closed popup|cancel/i;

/** The auth connector's login parameters for `request`. */
export function toLoginParams(request: LoginRequest) {
  return request.method === "email"
    ? {
        authConnection: AUTH_CONNECTION.EMAIL_PASSWORDLESS,
        loginHint: request.email,
      }
    : { authConnection: AUTH_CONNECTION.GOOGLE };
}

/**
 * Whether a failed login is the user closing it: a choice, not an error
 * worth a red toast. By the error's code, or by its message.
 */
export function isLoginCancelled(error: unknown): boolean {
  if (error instanceof WalletLoginError && error.code === POPUP_CLOSED_CODE) {
    return true;
  }
  return error instanceof Error && CANCELLED_MESSAGE.test(error.message);
}
