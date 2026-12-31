import type { PasskeyAssertion } from "@repo/payments/webauthn";

import type { AccountsModel } from "#/routes/accounts/model";

/** Only the canonical encoding: each value has one text. */
export function decodeBase64Url(text: string): Uint8Array | undefined {
  const bytes = Buffer.from(text, "base64url");
  return bytes.toString("base64url") === text
    ? new Uint8Array(bytes)
    : undefined;
}

/** `undefined` if some field isn't canonical base64url. Lengths: the model's. */
export function parseAssertion(
  assertion: AccountsModel["assertion"],
): PasskeyAssertion | undefined {
  const authenticatorData = decodeBase64Url(assertion.authenticatorData);
  const clientDataJson = decodeBase64Url(assertion.clientDataJson);
  const signature = decodeBase64Url(assertion.signature);
  if (
    authenticatorData === undefined ||
    clientDataJson === undefined ||
    signature === undefined
  ) {
    return undefined;
  }
  return { authenticatorData, clientDataJson, signature };
}
