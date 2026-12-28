import type { ApiClient } from "@repo/api-client/client";
import type { PasskeyAssertion } from "@repo/payments/webauthn";

import { toBase64Url } from "#/features/sign-up/utils/base64-url";
import type { Passkey } from "#/lib/passkey";

/** The body of `POST /accounts/wallet`. */
export type WalletBody = Parameters<ApiClient["accounts"]["wallet"]["post"]>[0];

export function toWalletBody(
  { credentialId, publicKey }: Passkey,
  slot: bigint,
  { authenticatorData, clientDataJson, signature }: PasskeyAssertion,
): WalletBody {
  return {
    credentialId: toBase64Url(credentialId),
    publicKey: toBase64Url(publicKey),
    slot: slot.toString(),
    assertion: {
      authenticatorData: toBase64Url(authenticatorData),
      clientDataJson: toBase64Url(clientDataJson),
      signature: toBase64Url(signature),
    },
  };
}
