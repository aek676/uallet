import { address, type MaybeEncodedAccount } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MERCHANT_REGISTRY } from "@repo/payments/config";
import { getMerchantAttestationAddress } from "@repo/payments/merchant-registry";
import { merchantAttestationAccount } from "@repo/payments/testing/merchant-attestation";

import { createMerchantLookup } from "#/lib/merchant-lookup";
import type { FetchAccount } from "#/lib/solana-rpc";

const MERCHANT = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
const OTHER = address("FB4F7rai1R7f6BUWWaZvdeni2Uses1Tz1Sm5yWEfYP5o");
const ATTESTATION = await getMerchantAttestationAddress(MERCHANT);
const NOW = new Date("2026-11-28T12:00:00Z");

const registered = (name = "Cafetería Central"): MaybeEncodedAccount =>
  merchantAttestationAccount({
    merchant: MERCHANT,
    address: ATTESTATION,
    name,
  });
const missing: MaybeEncodedAccount = { exists: false, address: ATTESTATION };

beforeEach(() => {
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

const after = (ms: number) => {
  vi.setSystemTime(new Date(NOW.getTime() + ms));
};

function setup(account: MaybeEncodedAccount = registered()) {
  const fetchAccount = vi.fn<FetchAccount>(() => Promise.resolve(account));
  return { fetchAccount, findMerchant: createMerchantLookup({ fetchAccount }) };
}

describe("createMerchantLookup", () => {
  it("finds a registered merchant and its name, at its attestation's address", async () => {
    const { fetchAccount, findMerchant } = setup();
    await expect(findMerchant(MERCHANT)).resolves.toEqual({
      ok: true,
      merchant: { address: MERCHANT, name: "Cafetería Central" },
    });
    expect(fetchAccount).toHaveBeenCalledWith(ATTESTATION);
  });

  it.each([
    ["no attestation", missing, "missing"],
    [
      "another merchant's attestation",
      merchantAttestationAccount({
        merchant: MERCHANT,
        address: ATTESTATION,
        nonce: OTHER,
      }),
      "wrong-registry",
    ],
    [
      "an expired attestation",
      merchantAttestationAccount({
        merchant: MERCHANT,
        address: ATTESTATION,
        expiry: BigInt(NOW.getTime() / 1000 - 1),
      }),
      "expired",
    ],
  ])("isn't a merchant with %s", async (_, account, reason) => {
    const { findMerchant } = setup(account);
    await expect(findMerchant(MERCHANT)).resolves.toEqual({
      ok: false,
      error: "not_a_merchant",
      reason,
    });
  });

  it("reports an RPC failure, and asks again next time", async () => {
    const cause = new Error("RPC down");
    const { fetchAccount, findMerchant } = setup();
    fetchAccount.mockRejectedValueOnce(cause);

    await expect(findMerchant(MERCHANT)).resolves.toEqual({
      ok: false,
      error: "rpc_unavailable",
      cause,
    });
    await expect(findMerchant(MERCHANT)).resolves.toMatchObject({ ok: true });
    expect(fetchAccount).toHaveBeenCalledTimes(2);
  });

  it("shares one read between concurrent lookups", async () => {
    const { fetchAccount, findMerchant } = setup();
    const read = Promise.withResolvers<MaybeEncodedAccount>();
    fetchAccount.mockImplementationOnce(() => read.promise);

    const lookups = [findMerchant(MERCHANT), findMerchant(MERCHANT)];
    read.resolve(registered());

    for (const lookup of await Promise.all(lookups)) {
      expect(lookup).toEqual({
        ok: true,
        merchant: { address: MERCHANT, name: "Cafetería Central" },
      });
    }
    expect(fetchAccount).toHaveBeenCalledTimes(1);
  });

  it("reads the chain on a fresh lookup even while another read is in flight", async () => {
    const { fetchAccount, findMerchant } = setup();
    const display = Promise.withResolvers<MaybeEncodedAccount>();
    fetchAccount.mockImplementationOnce(() => display.promise);

    const shown = findMerchant(MERCHANT);
    await vi.waitFor(() => {
      expect(fetchAccount).toHaveBeenCalledTimes(1);
    });
    const login = findMerchant(MERCHANT, { fresh: true });
    display.resolve(missing);

    await expect(login).resolves.toMatchObject({ ok: true });
    await expect(shown).resolves.toMatchObject({
      ok: false,
      error: "not_a_merchant",
    });
    expect(fetchAccount).toHaveBeenCalledTimes(2);
  });

  it("doesn't let an older read evict a newer one", async () => {
    const { fetchAccount, findMerchant } = setup();
    const older = Promise.withResolvers<MaybeEncodedAccount>();
    const newer = Promise.withResolvers<MaybeEncodedAccount>();
    fetchAccount
      .mockImplementationOnce(() => older.promise)
      .mockImplementationOnce(() => newer.promise);

    const slow = findMerchant(MERCHANT, { fresh: true });
    await vi.waitFor(() => {
      expect(fetchAccount).toHaveBeenCalledTimes(1);
    });
    const login = findMerchant(MERCHANT, { fresh: true });
    older.resolve(missing);
    await expect(slow).resolves.toMatchObject({ error: "not_a_merchant" });

    const joining = findMerchant(MERCHANT);
    newer.resolve(registered());

    await expect(login).resolves.toMatchObject({ ok: true });
    await expect(joining).resolves.toMatchObject({ ok: true });
    expect(fetchAccount).toHaveBeenCalledTimes(2);
  });

  it("reuses an answer for 60 s", async () => {
    const { fetchAccount, findMerchant } = setup();
    await findMerchant(MERCHANT);
    after(59_999);
    await findMerchant(MERCHANT);
    expect(fetchAccount).toHaveBeenCalledTimes(1);

    after(60_000);
    await findMerchant(MERCHANT);
    expect(fetchAccount).toHaveBeenCalledTimes(2);
  });

  it("sees a removed merchant, and a rename, once the answer expires", async () => {
    const { fetchAccount, findMerchant } = setup();
    await findMerchant(MERCHANT);

    fetchAccount.mockResolvedValue(missing);
    after(30_000);
    await expect(findMerchant(MERCHANT)).resolves.toMatchObject({ ok: true });
    after(60_000);
    await expect(findMerchant(MERCHANT)).resolves.toMatchObject({
      error: "not_a_merchant",
    });

    fetchAccount.mockResolvedValue(registered("Bar Nuevo"));
    after(120_000);
    await expect(findMerchant(MERCHANT)).resolves.toEqual({
      ok: true,
      merchant: { address: MERCHANT, name: "Bar Nuevo" },
    });
  });

  it("doesn't reuse an answer past the attestation's own expiry", async () => {
    const expiresIn = 10;
    const { fetchAccount, findMerchant } = setup(
      merchantAttestationAccount({
        merchant: MERCHANT,
        address: ATTESTATION,
        expiry: BigInt(NOW.getTime() / 1000 + expiresIn),
      }),
    );
    await findMerchant(MERCHANT);
    after(expiresIn * 1000);
    await findMerchant(MERCHANT);
    expect(fetchAccount).toHaveBeenCalledTimes(2);
  });

  it("reads the chain on a fresh lookup, and caches what it finds", async () => {
    const { fetchAccount, findMerchant } = setup(missing);
    await expect(findMerchant(MERCHANT)).resolves.toMatchObject({ ok: false });

    fetchAccount.mockResolvedValue(registered());
    await expect(
      findMerchant(MERCHANT, { fresh: true }),
    ).resolves.toMatchObject({ ok: true });
    await expect(findMerchant(MERCHANT)).resolves.toMatchObject({ ok: true });
    expect(fetchAccount).toHaveBeenCalledTimes(2);
  });

  it("doesn't cache a fresh lookup of an address that isn't a merchant", async () => {
    const { fetchAccount, findMerchant } = setup(missing);
    await findMerchant(MERCHANT, { fresh: true });
    await findMerchant(MERCHANT);
    expect(fetchAccount).toHaveBeenCalledTimes(2);
  });

  it("forgets a cached merchant when a fresh lookup finds it removed", async () => {
    const { fetchAccount, findMerchant } = setup();
    await findMerchant(MERCHANT);
    fetchAccount.mockResolvedValue(missing);

    await findMerchant(MERCHANT, { fresh: true });
    await expect(findMerchant(MERCHANT)).resolves.toMatchObject({
      error: "not_a_merchant",
    });
  });

  it.each([
    ["registered", missing, registered(), { ok: true }],
    ["removed", registered(), missing, { error: "not_a_merchant" }],
  ])(
    "doesn't let an older read hide that a newer one found the merchant %s",
    async (_, before, now, expected) => {
      const { fetchAccount, findMerchant } = setup(now);
      const older = Promise.withResolvers<MaybeEncodedAccount>();
      fetchAccount.mockImplementationOnce(() => older.promise);

      const slow = findMerchant(MERCHANT);
      await vi.waitFor(() => {
        expect(fetchAccount).toHaveBeenCalledTimes(1);
      });
      await findMerchant(MERCHANT, { fresh: true });
      older.resolve(before);
      await slow;

      await expect(findMerchant(MERCHANT)).resolves.toMatchObject(expected);
    },
  );

  it("uses the registry it's given", async () => {
    const registry = { ...MERCHANT_REGISTRY, credential: OTHER };
    const fetchAccount = vi.fn<FetchAccount>(() => Promise.resolve(missing));
    await createMerchantLookup({ fetchAccount, registry })(MERCHANT);
    expect(fetchAccount).toHaveBeenCalledWith(
      await getMerchantAttestationAddress(MERCHANT, registry),
    );
  });
});
