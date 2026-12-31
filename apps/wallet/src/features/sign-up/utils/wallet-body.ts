import type { ApiClient } from "@repo/api-client/client";
import type { PasskeyAssertion } from "@repo/payments/webauthn";

import type { Passkey } from "#/lib/passkey";
import { toBase64Url } from "#/utils/base64-url";
import { encodeAssertion } from "#/utils/encode-assertion";

/** The body of `POST /accounts/wallet`. */
export type WalletBody = Parameters<ApiClient["accounts"]["wallet"]["post"]>[0];

export function toWalletBody(
  { credentialId, publicKey }: Passkey,
  slot: bigint,
  assertion: PasskeyAssertion,
): WalletBody {
  return {
    credentialId: toBase64Url(credentialId),
    publicKey: toBase64Url(publicKey),
    slot: slot.toString(),
    assertion: encodeAssertion(assertion),
  };
}
