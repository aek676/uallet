import { address } from "@solana/kit";
import { decodeJwt } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSessionTokens } from "#/lib/session-token";

const ADDRESS = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
const NOW = new Date("2026-11-28T12:00:00Z");
const KEY = crypto.getRandomValues(new Uint8Array(32));

beforeEach(() => {
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const wallet = createSessionTokens({ key: KEY, kind: "wallet" });
const merchant = createSessionTokens({ key: KEY, kind: "merchant" });

describe("createSessionTokens", () => {
  it.each([
    ["wallet", wallet],
    ["merchant", merchant],
  ])("verifies its own %s sessions", async (_, sessions) => {
    const { token } = await sessions.sign(ADDRESS);
    await expect(sessions.verify(token)).resolves.toBe(ADDRESS);
  });

  it("never verifies a session of another kind, with the same key", async () => {
    const walletSession = await wallet.sign(ADDRESS);
    const merchantSession = await merchant.sign(ADDRESS);
    await expect(merchant.verify(walletSession.token)).resolves.toBeUndefined();
    await expect(wallet.verify(merchantSession.token)).resolves.toBeUndefined();
  });

  it("gives wallet sessions their own audience", async () => {
    const { token } = await wallet.sign(ADDRESS);
    expect(decodeJwt(token)).toMatchObject({
      aud: "uallet-wallet",
      iss: "uallet-api",
      sub: ADDRESS,
    });
  });

  it("gives merchant sessions their own audience", async () => {
    const { token } = await merchant.sign(ADDRESS);
    expect(decodeJwt(token)).toMatchObject({
      aud: "uallet-merchant",
      iss: "uallet-api",
    });
  });

  it.each([
    ["wallet", wallet, 60 * 60],
    ["merchant", merchant, 12 * 60 * 60],
  ])("a %s session expires on time", async (_, sessions, ttlSeconds) => {
    const { token, expiresAt } = await sessions.sign(ADDRESS);
    expect(expiresAt).toEqual(new Date(NOW.getTime() + ttlSeconds * 1000));

    vi.setSystemTime(new Date(expiresAt.getTime() - 1000));
    await expect(sessions.verify(token)).resolves.toBe(ADDRESS);
    vi.setSystemTime(expiresAt);
    await expect(sessions.verify(token)).resolves.toBeUndefined();
  });

  it("rejects a session signed with another key", async () => {
    const other = createSessionTokens({
      key: crypto.getRandomValues(new Uint8Array(32)),
      kind: "merchant",
    });
    const { token } = await other.sign(ADDRESS);
    await expect(merchant.verify(token)).resolves.toBeUndefined();
  });

  it("refuses a key shorter than 32 bytes", () => {
    expect(() =>
      createSessionTokens({ key: new Uint8Array(31), kind: "merchant" }),
    ).toThrow("at least 32 bytes");
  });
});
