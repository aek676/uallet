import { address, type ReadonlyUint8Array } from "@solana/kit";
import { z } from "zod";

import { deleteAccountChallenge } from "@repo/accounts/passkey-challenge";
import { isSignedBy, isUserVerified } from "@repo/payments/webauthn";

import type { Passkey } from "#/lib/passkey";
import { json, stubApi } from "#/testing/stub-api";
import { fromBase64Url, toBase64Url } from "#/utils/base64-url";

export const STUDENT = {
  address: address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99"),
  email: "ana@inlumine.ual.es",
};

export const deletionBody = z.object({
  nonce: z.string(),
  assertion: z.object({
    authenticatorData: z.string(),
    clientDataJson: z.string(),
    signature: z.string(),
  }),
});

/**
 * The API's routes to delete an account, with its real check of the passkey's
 * answer, for a student who's logged in. It stubs `fetch`:
 * `vi.unstubAllGlobals()` afterwards.
 */
export function fakeAccountApi() {
  /** The passkey of the student's wallet. */
  let wallet: ReadonlyUint8Array | undefined;
  const api = {
    /** The student of the browser's cookie. */
    session: STUDENT as typeof STUDENT | null,
    /** The nonces given and not used. */
    nonces: new Set<string>(),
    deleted: false,
    /** Deletions aren't answered until it resolves. */
    hold: Promise.resolve(),
    /** Whether the next deletion's answer is lost on its way back. */
    loseAnswer: false,
    register({ publicKey }: Passkey) {
      wallet = publicKey;
    },
    ...stubApi(answer),
    sent: (route: string) =>
      api.requests.filter((request) => request.route === route),
  };

  async function remove(body: unknown): Promise<Response> {
    await api.hold;
    if (!api.session) return json({ error: "invalid_session" }, 401);
    const { nonce, assertion } = deletionBody.parse(body);
    if (!api.nonces.has(nonce)) {
      return json({ error: "challenge_expired" }, 400);
    }
    const given = {
      authenticatorData: fromBase64Url(assertion.authenticatorData),
      clientDataJson: fromBase64Url(assertion.clientDataJson),
      signature: fromBase64Url(assertion.signature),
    };
    const signed =
      wallet !== undefined &&
      (await isSignedBy(wallet, deleteAccountChallenge(nonce), given));
    if (!signed || !isUserVerified(given)) {
      return json({ error: "invalid_signature" }, 400);
    }
    api.nonces.delete(nonce);
    api.deleted = true;
    api.session = null;
    if (api.loseAnswer) {
      api.loseAnswer = false;
      throw new TypeError("Failed to fetch");
    }
    return json({ ok: true });
  }

  async function answer(route: string, body: unknown): Promise<Response> {
    switch (route) {
      case "POST /accounts/challenges": {
        const nonce = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
        api.nonces.add(nonce);
        return json({ nonce, expiresAt: new Date().toISOString() });
      }
      case "GET /accounts/session":
        return api.session
          ? json(api.session)
          : json({ error: "invalid_session" }, 401);
      case "POST /accounts/deletion":
        return remove(body);
      default:
        return json({ error: "not_found" }, 404);
    }
  }
  return api;
}
