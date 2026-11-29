import { AUTH_CONNECTION, WalletLoginError } from "@web3auth/no-modal";
import { describe, expect, it } from "vitest";

import {
  isLoginCancelled,
  POPUP_CLOSED_CODE,
  toLoginParams,
} from "#/web3auth/login";

describe("toLoginParams", () => {
  it("logs in by email without a password, with the email as hint", () => {
    expect(
      toLoginParams({ method: "email", email: "alice@inlumine.ual.es" }),
    ).toStrictEqual({
      authConnection: AUTH_CONNECTION.EMAIL_PASSWORDLESS,
      loginHint: "alice@inlumine.ual.es",
    });
  });

  it("logs in with Google", () => {
    expect(toLoginParams({ method: "google" })).toStrictEqual({
      authConnection: AUTH_CONNECTION.GOOGLE,
    });
  });
});

describe("isLoginCancelled", () => {
  it("is Web3Auth's popup closed error", () => {
    const error = WalletLoginError.popupClosed();
    expect(error.code).toBe(POPUP_CLOSED_CODE);
    expect(isLoginCancelled(error)).toBe(true);
  });

  // The SDK's own messages (@web3auth/no-modal and @web3auth/auth 11.4.3).
  it.each([
    "user closed popup",
    "Wallet popup has been closed by the user",
    "login popup has been closed by the user",
    "Wallet window has been closed by the user",
    "login_cancelled",
  ])("is an error that says so: %s", (message) => {
    expect(isLoginCancelled(new Error(message))).toBe(true);
  });

  it.each(["Stream closed", "Login failed", "Network error"])(
    "isn't any other failure: %s",
    (message) => {
      expect(isLoginCancelled(new Error(message))).toBe(false);
    },
  );

  it("isn't another login error, nor something that isn't an error", () => {
    expect(isLoginCancelled(WalletLoginError.connectionError())).toBe(false);
    expect(isLoginCancelled("closed by the user")).toBe(false);
  });
});
