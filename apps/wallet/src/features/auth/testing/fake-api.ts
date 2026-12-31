import { address, type ReadonlyUint8Array } from "@solana/kit";
import { z } from "zod";

import { loginChallenge } from "@repo/accounts/passkey-challenge";
import { isSignedBy, isUserVerified } from "@repo/payments/webauthn";

import type { Passkey } from "#/lib/passkey";
import { json, stubApi } from "#/testing/stub-api";
import { fromBase64Url, toBase64Url } from "#/utils/base64-url";

export const STUDENT = {
  address: address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99"),
  email: "ana@inlumine.ual.es",
};

export const loginBody = z.object({
  credentialId: z.string(),
  nonce: z.string(),
  assertion: z.object({
    authenticatorData: z.string(),
    clientDataJson: z.string(),
    signature: z.string(),
  }),
});

/**
 * The API's login routes, with its real check of the passkey's answer and
 * nonces that work once. It stubs `fetch`: `vi.unstubAllGlobals()` afterwards.
 */
export function fakeLoginApi() {
  /** Public keys, by credential id, of the passkeys that have an account. */
  const passkeys = new Map<string, ReadonlyUint8Array>();
  const api = {
    /** The student of the browser's cookie. */
    session: null as typeof STUDENT | null,
    /** The nonces given and not used. */
    nonces: new Set<string>(),
    /** What the next nonces are, instead of random ones. */
    nonce: undefined as string | undefined,
    /** Whether the student's wallet was never created. */
    noWallet: false,
    /** Gives the passkey's account the wallet, with its key or another. */
    register({ credentialId, publicKey }: Passkey, key = publicKey) {
      passkeys.set(toBase64Url(credentialId), key);
    },
    ...stubApi(answer),
    sent: (route: string) =>
      api.requests.filter((request) => request.route === route),
  };

  async function logIn(body: unknown): Promise<Response> {
    const { credentialId, nonce, assertion } = loginBody.parse(body);
    if (!api.nonces.has(nonce)) {
      return json({ error: "challenge_expired" }, 400);
    }
    const passkey = passkeys.get(credentialId);
    if (!passkey) return json({ error: "unknown_passkey" }, 404);
    if (api.noWallet) return json({ error: "no_wallet" }, 409);
    const given = {
      authenticatorData: fromBase64Url(assertion.authenticatorData),
      clientDataJson: fromBase64Url(assertion.clientDataJson),
      signature: fromBase64Url(assertion.signature),
    };
    const signed = await isSignedBy(passkey, loginChallenge(nonce), given);
    if (!signed || !isUserVerified(given)) {
      return json({ error: "invalid_signature" }, 400);
    }
    api.nonces.delete(nonce);
    api.session = STUDENT;
    return json(STUDENT);
  }

  async function answer(route: string, body: unknown): Promise<Response> {
    switch (route) {
      case "POST /accounts/challenges": {
        const nonce =
          api.nonce ?? toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
        api.nonces.add(nonce);
        return json({ nonce, expiresAt: new Date().toISOString() });
      }
      case "POST /accounts/session":
        return logIn(body);
      case "GET /accounts/session":
        return api.session
          ? json(api.session)
          : json({ error: "invalid_session" }, 401);
      case "DELETE /accounts/session":
        api.session = null;
        return json({ ok: true });
      default:
        return json({ error: "not_found" }, 404);
    }
  }
  return api;
}
