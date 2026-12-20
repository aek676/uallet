import { address } from "@solana/kit";
import { decodeJwt, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { newAccountNumber } from "#/lib/account-number";
import { createEmailProofs } from "#/lib/email-proof";
import { createSessionTokens } from "#/lib/session-token";

const NOW = new Date("2026-12-20T12:00:00Z");
const KEY = crypto.getRandomValues(new Uint8Array(32));
const ACCOUNT = newAccountNumber();
const proofs = createEmailProofs(KEY);

beforeEach(() => {
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createEmailProofs", () => {
  it("verifies its own proofs", async () => {
    const { token } = await proofs.sign(ACCOUNT);

    await expect(proofs.verify(token)).resolves.toBe(ACCOUNT);
    expect(decodeJwt(token)).toMatchObject({
      aud: "uallet-email",
      iss: "uallet-api",
      sub: ACCOUNT,
    });
  });

  it("expires after 15 minutes", async () => {
    const { token, expiresAt } = await proofs.sign(ACCOUNT);
    expect(expiresAt).toEqual(new Date(NOW.getTime() + 15 * 60 * 1000));

    vi.setSystemTime(new Date(expiresAt.getTime() - 1000));
    await expect(proofs.verify(token)).resolves.toBe(ACCOUNT);
    vi.setSystemTime(expiresAt);
    await expect(proofs.verify(token)).resolves.toBeUndefined();
  });

  it("never takes a session, nor passes for one, with the same key", async () => {
    const wallet = createSessionTokens({ key: KEY, kind: "wallet" });
    const session = await wallet.sign(
      address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct"),
    );
    const proof = await proofs.sign(ACCOUNT);

    await expect(proofs.verify(session.token)).resolves.toBeUndefined();
    await expect(wallet.verify(proof.token)).resolves.toBeUndefined();
  });

  it("refuses a proof signed with another key", async () => {
    const other = createEmailProofs(crypto.getRandomValues(new Uint8Array(32)));
    const { token } = await other.sign(ACCOUNT);

    await expect(proofs.verify(token)).resolves.toBeUndefined();
  });

  it("refuses a subject that isn't an account number", async () => {
    const token = await new SignJWT()
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("not-an-account")
      .setIssuer("uallet-api")
      .setAudience("uallet-email")
      .setExpirationTime("15m")
      .sign(KEY);

    await expect(proofs.verify(token)).resolves.toBeUndefined();
  });

  it("refuses a key shorter than 32 bytes", () => {
    expect(() => createEmailProofs(new Uint8Array(31))).toThrow(
      "at least 32 bytes",
    );
  });
});
