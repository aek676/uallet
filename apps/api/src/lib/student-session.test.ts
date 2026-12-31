import { address } from "@solana/kit";
import { decodeJwt, SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { newAccountNumber } from "#/lib/account-number";
import { createEmailProofs } from "#/lib/email/proof";
import { createSessionTokens } from "#/lib/session-token";
import { createStudentSessions } from "#/lib/student-session";

const NOW = new Date("2026-12-23T12:00:00Z");
const KEY = crypto.getRandomValues(new Uint8Array(32));
const ACCOUNT = newAccountNumber();
const sessions = createStudentSessions(KEY);

beforeEach(() => {
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createStudentSessions", () => {
  it("verifies its own sessions", async () => {
    const { token } = await sessions.sign(ACCOUNT);

    await expect(sessions.verify(token)).resolves.toBe(ACCOUNT);
    expect(decodeJwt(token)).toMatchObject({
      aud: "uallet-student",
      iss: "uallet-api",
      sub: ACCOUNT,
    });
  });

  it("expires after 1 hour", async () => {
    const { token, expiresAt } = await sessions.sign(ACCOUNT);
    expect(expiresAt).toEqual(new Date(NOW.getTime() + 60 * 60 * 1000));

    vi.setSystemTime(new Date(expiresAt.getTime() - 1000));
    await expect(sessions.verify(token)).resolves.toBe(ACCOUNT);
    vi.setSystemTime(expiresAt);
    await expect(sessions.verify(token)).resolves.toBeUndefined();
  });

  it("never takes an email proof, nor passes for one, with the same key", async () => {
    const proofs = createEmailProofs(KEY);
    const proof = await proofs.sign(ACCOUNT);
    const session = await sessions.sign(ACCOUNT);

    await expect(sessions.verify(proof.token)).resolves.toBeUndefined();
    await expect(proofs.verify(session.token)).resolves.toBeUndefined();
  });

  it.each(["wallet", "merchant"] as const)(
    "never takes a %s session, nor passes for one, with the same key",
    async (kind) => {
      const others = createSessionTokens({ key: KEY, kind });
      const other = await others.sign(
        address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct"),
      );
      const session = await sessions.sign(ACCOUNT);

      await expect(sessions.verify(other.token)).resolves.toBeUndefined();
      await expect(others.verify(session.token)).resolves.toBeUndefined();
    },
  );

  it("refuses a session signed with another key", async () => {
    const other = createStudentSessions(
      crypto.getRandomValues(new Uint8Array(32)),
    );
    const { token } = await other.sign(ACCOUNT);

    await expect(sessions.verify(token)).resolves.toBeUndefined();
  });

  it("refuses a subject that isn't an account number", async () => {
    const token = await new SignJWT()
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("not-an-account")
      .setIssuer("uallet-api")
      .setAudience("uallet-student")
      .setExpirationTime("1h")
      .sign(KEY);

    await expect(sessions.verify(token)).resolves.toBeUndefined();
  });

  it("refuses a key shorter than 32 bytes", () => {
    expect(() => createStudentSessions(new Uint8Array(31))).toThrow(
      "at least 32 bytes",
    );
  });
});
