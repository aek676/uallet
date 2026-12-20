import { describe, expect, it } from "vitest";

import {
  getSwigConfigAddress,
  getSwigWalletAddress,
} from "@repo/payments/swig-payment";

import { createWalletAddresses } from "#/lib/wallet-address";

const SECRET = new Uint8Array(32).fill(5);
const ACCOUNT = "0b9c5e2a-3f4d-4c1b-9a8e-7d6f5e4c3b2a";
const walletOf = createWalletAddresses(SECRET);

describe("createWalletAddresses", () => {
  // Computed once (and checked with Python's `hmac`): if this changes, every
  // wallet's address has changed.
  it("never changes how it works the wallet out", async () => {
    const wallet = await walletOf(ACCOUNT, 1);

    expect(Buffer.from(wallet.id).toString("hex")).toBe(
      "02d1d0a5ad31906af54973d6f9da83359f37260634a9eef0b1ad4786cf240e4a",
    );
    expect(wallet.config).toBe("ATBrem3XH2qaBRBaGRpYjCugRdPQQaqvUWt5jVBN6d9P");
    expect(wallet.address).toBe("5iYPizkLDajug4U8LDM7fYWq9EBCkTjZSvL2FyzqJpuH");
  });

  it("gives the config and address Swig derives from the id", async () => {
    const wallet = await walletOf(ACCOUNT, 1);
    const config = await getSwigConfigAddress(wallet.id);

    expect(wallet.config).toBe(config);
    expect(wallet.address).toBe(await getSwigWalletAddress(config));
  });

  it.each([
    ["wallet number", () => walletOf(ACCOUNT, 2)],
    ["account", () => walletOf("0b9c5e2a-3f4d-4c1b-9a8e-7d6f5e4c3b2b", 1)],
    [
      "secret",
      () => createWalletAddresses(new Uint8Array(32).fill(6))(ACCOUNT, 1),
    ],
  ])("gives another wallet for another %s", async (_, other) => {
    const [wallet, otherWallet] = await Promise.all([
      walletOf(ACCOUNT, 1),
      other(),
    ]);

    expect(otherWallet.address).not.toBe(wallet.address);
  });

  it.each([
    ["an uppercase UUID", ACCOUNT.toUpperCase()],
    ["a UUID without dashes", ACCOUNT.replaceAll("-", "")],
    ["anything else", "1"],
  ])("refuses %s as the account number", async (_, number) => {
    await expect(walletOf(number, 1)).rejects.toThrow(TypeError);
  });

  it.each([0, -1, 1.5, 2 ** 32])(
    "refuses %s as the wallet number",
    async (number) => {
      await expect(walletOf(ACCOUNT, number)).rejects.toThrow(RangeError);
    },
  );

  it("refuses a secret that isn't 32 bytes", () => {
    expect(() => createWalletAddresses(new Uint8Array(16))).toThrow(RangeError);
  });
});
