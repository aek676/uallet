import type { PasskeyAssertion } from "@repo/payments/webauthn";

import { toBase64Url } from "#/utils/base64-url";

/** A passkey's answer, as the API takes it. */
export function encodeAssertion({
  authenticatorData,
  clientDataJson,
  signature,
}: PasskeyAssertion) {
  return {
    authenticatorData: toBase64Url(authenticatorData),
    clientDataJson: toBase64Url(clientDataJson),
    signature: toBase64Url(signature),
  };
}
