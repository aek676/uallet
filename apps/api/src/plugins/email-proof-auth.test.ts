import { Elysia } from "elysia";
import { describe, expect, it } from "vitest";

import { newAccountNumber } from "#/lib/account-number";
import { createEmailProofs } from "#/lib/email/proof";
import { newSecretToken } from "#/lib/secret-token";
import { emailProofAuth } from "#/plugins/email-proof-auth";

const KEY = crypto.getRandomValues(new Uint8Array(32));
const ACCOUNT = newAccountNumber();
const proofs = createEmailProofs(KEY);

const app = new Elysia()
  .use(emailProofAuth(proofs))
  .get("/account", ({ account }) => account, { emailProof: true });

async function get(authorization?: string) {
  return app.handle(
    new Request("http://localhost/account", {
      headers: authorization === undefined ? {} : { authorization },
    }),
  );
}

describe("emailProofAuth", () => {
  it("resolves the account of a proof", async () => {
    const { token } = await proofs.sign(ACCOUNT);

    const response = await get(`Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(ACCOUNT);
  });

  it("answers 401 to anything else", async () => {
    // A student's session token, which the cookie carries.
    const session = newSecretToken();

    const responses = await Promise.all(
      [undefined, "Bearer nonsense", `Bearer ${session.token}`].map(get),
    );

    for (const response of responses) {
      expect(response.status).toBe(401);
    }
    await expect(
      Promise.all(responses.map((response) => response.json())),
    ).resolves.toStrictEqual(
      Array.from({ length: 3 }, () => ({ error: "invalid_proof" })),
    );
  });
});
