import { describe, expect, it } from "vitest";

import { ApiError } from "@repo/api-client/errors";

import {
  checkCodeErrorText,
  creationFailureOf,
  retryErrorText,
  sendCodeErrorText,
} from "#/features/sign-up/utils/sign-up-errors";
import { PasskeyError } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";
import { passkeyMessage } from "#/utils/passkey-message";

function apiError(status: number, error?: string, retryAfter?: number) {
  return new ApiError("failed", {
    response: new Response(null, {
      status,
      headers: retryAfter ? { "retry-after": String(retryAfter) } : {},
    }),
    body: error ? { error } : "a proxy's page",
  });
}

const noResponse = new ApiError("The API didn't answer");

describe("creationFailureOf", () => {
  it.each([
    [noResponse, "retry"],
    [apiError(502), "retry"],
    [apiError(503, "not_confirmed"), "retry"],
    [apiError(503, "rpc_unavailable"), "retry"],
    [apiError(503, "sponsor_unavailable"), "retry"],
    [apiError(429, "rate_limited"), "retry"],
    [apiError(500, "internal_error"), "retry"],
    [new Error("anything"), "retry"],
    [apiError(400, "signature_expired"), "sign-again"],
    [apiError(400, "invalid_signature"), "sign-again"],
    [apiError(400, "invalid_body"), "sign-again"],
    [apiError(400, "invalid_passkey"), "new-passkey"],
    [apiError(409, "passkey_in_use"), "new-passkey"],
    [apiError(401, "invalid_proof"), "new-code"],
    [apiError(409, "wallet_exists"), "wallet-exists"],
    [apiError(429, "daily_limit_reached"), "daily-limit"],
  ])("%# is %s", (error, kind) => {
    expect(creationFailureOf(error)).toEqual({ kind });
  });
});

describe("error texts", () => {
  it("says how long to wait", () => {
    expect(sendCodeErrorText(apiError(429, "rate_limited", 45))).toBe(
      m.wallet_rate_limited_for({ time: "45 seconds" }),
    );
    expect(retryErrorText(apiError(429, "rate_limited", 61))).toBe(
      m.wallet_rate_limited_for({ time: "2 minutes" }),
    );
  });

  it("names each problem of the codes", () => {
    expect(sendCodeErrorText(apiError(400, "invalid_email"))).toBe(
      m.email_invalid(),
    );
    expect(sendCodeErrorText(apiError(503, "email_unavailable"))).toBe(
      m.wallet_sign_up_email_unavailable(),
    );
    expect(checkCodeErrorText(apiError(400, "wrong_code"))).toBe(
      m.wallet_sign_up_wrong_code(),
    );
    expect(checkCodeErrorText(apiError(400, "code_expired"))).toBe(
      m.wallet_sign_up_code_expired(),
    );
    expect(checkCodeErrorText(apiError(400, "code_out_of_checks"))).toBe(
      m.wallet_sign_up_code_out_of_checks(),
    );
    expect(checkCodeErrorText(noResponse)).toBe(m.wallet_request_offline());
  });

  it("doesn't show a closed prompt as an error", () => {
    expect(passkeyMessage(new PasskeyError("cancelled")).isError).toBe(false);
    expect(passkeyMessage(new PasskeyError("unsupported")).isError).toBe(true);
  });
});
