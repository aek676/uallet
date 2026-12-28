import { address, blockhash } from "@solana/kit";
import { z } from "zod";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { getSwigConfigAddress } from "@repo/payments/swig-payment";
import { checkSwigWalletCreation } from "@repo/payments/swig-wallet-creation";

import { json, stubApi } from "#/testing/stub-api";
import { fromBase64Url } from "#/utils/base64-url";

export const CODE = "123456";
export const WALLET = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const FEE_PAYER = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
const ID = Uint8Array.from({ length: 32 }, (_, i) => i);

const bytes = z.string();
const walletBody = z.object({
  credentialId: bytes,
  publicKey: bytes,
  slot: z.string(),
  assertion: z.object({
    authenticatorData: bytes,
    clientDataJson: bytes,
    signature: bytes,
  }),
});

/**
 * The API's sign-up routes, with its real check of the passkey's answer. It
 * stubs `fetch`: `vi.unstubAllGlobals()` afterwards.
 */
export function fakeApi() {
  const api = {
    slot: 10_000n,
    /** Whether the email has a wallet. */
    exists: false,
    /** How long ago `POST /accounts/wallet` sees the signed slot. */
    delaySlots: 10n,
    /** The next wallet is created but its answer is lost. */
    loseAnswer: false,
    /** Holds `POST /accounts/wallet` until resolved. */
    hold: undefined as Promise<void> | undefined,
    ...stubApi(answer),
    bodies: () =>
      api.requests.filter(({ route }) => route === "POST /accounts/wallet"),
    codesSent: () =>
      api.requests.filter(({ route }) => route === "POST /accounts/email-codes")
        .length,
  };

  async function create(body: z.infer<typeof walletBody>) {
    const { slot, assertion } = body;
    const currentSlot = BigInt(slot) + api.delaySlots;
    api.slot = currentSlot;
    const check = await checkSwigWalletCreation({
      id: ID,
      feePayer: FEE_PAYER,
      passkey: fromBase64Url(body.publicKey),
      slot: BigInt(slot),
      assertion: {
        authenticatorData: fromBase64Url(assertion.authenticatorData),
        clientDataJson: fromBase64Url(assertion.clientDataJson),
        signature: fromBase64Url(assertion.signature),
      },
      token: PAYMENT_TOKEN,
      lifetime: {
        blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
        lastValidBlockHeight: 1_000n,
      },
      currentSlot,
    });
    if (!check.ok) {
      return json(
        {
          error:
            check.problem === "expired"
              ? "signature_expired"
              : "invalid_signature",
        },
        400,
      );
    }
    api.exists = true;
    if (api.loseAnswer) {
      api.loseAnswer = false;
      throw new TypeError("Failed to fetch");
    }
    return json({ address: WALLET });
  }

  async function answer(route: string, body: unknown): Promise<Response> {
    switch (route) {
      case "POST /accounts/email-codes":
        return json({ expiresAt: new Date().toISOString() });
      case "POST /accounts/email-codes/check":
        return z.object({ code: z.string() }).parse(body).code === CODE
          ? json({ token: "proof", expiresAt: new Date().toISOString() })
          : json({ error: "wrong_code" }, 400);
      case "GET /accounts/wallet":
        return api.exists
          ? json({ error: "wallet_exists" }, 409)
          : json({
              config: await getSwigConfigAddress(ID),
              feePayer: FEE_PAYER,
              slot: api.slot.toString(),
            });
      // Creating the wallet opens the session.
      case "GET /accounts/session":
        return api.exists
          ? json({ address: WALLET, email: "ana@inlumine.ual.es" })
          : json({ error: "invalid_session" }, 401);
      case "POST /accounts/wallet":
        await api.hold;
        // Repeating the request of a wallet that's there is safe.
        return create(walletBody.parse(body));
      default:
        return json({ error: "not_found" }, 404);
    }
  }
  return api;
}
