import { p256 } from "@noble/curves/nist.js";
import { getBase64Decoder, type ReadonlyUint8Array } from "@solana/kit";

import type { SignWithPasskey } from "@repo/payments/swig-payment";
import { readPasskeyAssertion } from "@repo/payments/webauthn";

export interface SoftwarePasskey {
  /** Compressed, as Swig stores it. */
  publicKey: ReadonlyUint8Array;
  sign: SignWithPasskey;
}

async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

/**
 * A passkey without a device, which answers as a browser does: authenticator
 * data, client data and a DER signature. `clientData` adds or replaces fields
 * of the JSON, and `flags` replaces the authenticator data's: by default
 * present, verified and synced. `paymentSwigFixture` has a real one's answer.
 */
export function createSoftwarePasskey(
  clientData: Record<string, unknown> = {},
  { flags = 0x1d } = {},
): SoftwarePasskey {
  const secretKey = p256.utils.randomSecretKey();
  return {
    publicKey: p256.getPublicKey(secretKey, true),
    sign: async (challenge) => {
      const encoder = new TextEncoder();
      const authenticatorData = new Uint8Array([
        ...(await sha256(encoder.encode("localhost"))),
        flags,
        // A signature counter of 0.
        0,
        0,
        0,
        0,
      ]);
      const clientDataJSON = encoder.encode(
        JSON.stringify({
          type: "webauthn.get",
          challenge: getBase64Decoder()
            .decode(challenge)
            .replaceAll("+", "-")
            .replaceAll("/", "_")
            .replaceAll("=", ""),
          origin: "http://localhost:5173",
          crossOrigin: false,
          ...clientData,
        }),
      );
      const signature = new Uint8Array(
        p256.sign(
          new Uint8Array([
            ...authenticatorData,
            ...(await sha256(clientDataJSON)),
          ]),
          secretKey,
          { format: "der", lowS: false },
        ),
      );
      return readPasskeyAssertion({
        authenticatorData: authenticatorData.buffer,
        clientDataJSON: clientDataJSON.buffer,
        signature: signature.buffer,
      });
    },
  };
}
