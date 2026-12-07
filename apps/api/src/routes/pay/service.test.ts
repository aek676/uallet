import {
  address,
  blockhash,
  generateKeyPairSigner,
  getBase64Encoder,
  getPublicKeyFromAddress,
  getTransactionDecoder,
  verifySignature,
} from "@solana/kit";
import type { Selectable } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import { buildPaymentTransaction } from "@repo/payments/transfer";

import type { ChargesTable } from "#/lib/db/schema";
import type { FeePayer } from "#/lib/fee-payer";
import type { FindMerchant } from "#/lib/merchant-lookup";
import type { GetLatestBlockhash } from "#/lib/solana-rpc";
import type { SponsorBudget } from "#/plugins/rate-limit";
import {
  type ChargesByReference,
  createStoredPaymentBuilder,
} from "#/routes/pay/service";

const PAYER = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const NOW = new Date("2026-12-02T12:00:00.000Z");
const LIFETIME = {
  blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
  lastValidBlockHeight: 123_456_789n,
};

type StoredCharge = Selectable<ChargesTable>;

function pendingCharge(overrides: Partial<StoredCharge> = {}): StoredCharge {
  return {
    reference: createReference(),
    merchant: MERCHANT,
    amount: 1_200_000n,
    mint: PAYMENT_TOKEN.mint,
    message: "Café con leche",
    status: "pending",
    created_at: NOW,
    expires_at: new Date(NOW.getTime() + 15 * 60_000),
    paid_signature: null,
    paid_at: null,
    ...overrides,
  };
}

const registered: FindMerchant = () =>
  Promise.resolve({
    ok: true,
    merchant: { address: MERCHANT, name: "Cafetería Central" },
  });

async function setup({
  charge = pendingCharge(),
  findMerchant = registered,
  getLatestBlockhash = () => Promise.resolve(LIFETIME),
  sponsorBudget = () => ({ ok: true }),
  signTransactions,
}: {
  charge?: StoredCharge;
  findMerchant?: FindMerchant;
  getLatestBlockhash?: GetLatestBlockhash;
  sponsorBudget?: SponsorBudget;
  signTransactions?: FeePayer["signTransactions"];
} = {}) {
  const signer = await generateKeyPairSigner();
  const signSpy = vi.fn<FeePayer["signTransactions"]>(
    signTransactions ??
      ((transactions, config) => signer.signTransactions(transactions, config)),
  );
  const feePayer: FeePayer = {
    address: signer.address,
    signTransactions: signSpy,
  };
  const charges = new Map([[charge.reference, charge]]);
  const chargesByReference: ChargesByReference = {
    findByReference: (reference) => Promise.resolve(charges.get(reference)),
  };
  const budget = vi.fn<SponsorBudget>(sponsorBudget);
  const blockhashSpy = vi.fn<GetLatestBlockhash>(getLatestBlockhash);
  const build = createStoredPaymentBuilder({
    charges: chargesByReference,
    getLatestBlockhash: blockhashSpy,
    token: PAYMENT_TOKEN,
    findMerchant,
    feePayer,
    sponsorBudget: budget,
  });
  return { build, charge, feePayer, signSpy, budget, blockhashSpy };
}

beforeEach(() => {
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("createStoredPaymentBuilder", () => {
  it("answers the transaction signed by the fee payer", async () => {
    const { build, charge, feePayer, signSpy } = await setup();

    const result = await build(PAYER, charge.reference);

    if (!result.ok) throw new Error(`Expected success, got ${result.error}`);
    expect(result.feePayer).toBe(feePayer.address);
    expect(result.lastValidBlockHeight).toBe(
      LIFETIME.lastValidBlockHeight.toString(),
    );
    const decoded = getTransactionDecoder().decode(
      getBase64Encoder().encode(result.transaction),
    );
    const expected = await buildPaymentTransaction({
      request: {
        recipient: MERCHANT,
        amount: charge.amount,
        splToken: charge.mint,
        reference: [charge.reference],
        message: "Café con leche",
      },
      feePayer: feePayer.address,
      payer: PAYER,
      token: PAYMENT_TOKEN,
      lifetime: LIFETIME,
    });
    expect(decoded.messageBytes).toEqual(expected.messageBytes);
    expect(Object.keys(decoded.signatures).toSorted()).toEqual(
      [feePayer.address, PAYER].toSorted(),
    );
    expect(decoded.signatures[PAYER]).toBeNull();
    const signature = decoded.signatures[feePayer.address];
    if (signature === null || signature === undefined) {
      throw new Error("The fee payer's signature is missing");
    }
    expect(
      await verifySignature(
        await getPublicKeyFromAddress(feePayer.address),
        signature,
        decoded.messageBytes,
      ),
    ).toBe(true);
    expect(signSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["paid", { status: "paid" as const }],
    ["cancelled", { status: "cancelled" as const }],
    ["expired", { expires_at: new Date(NOW.getTime() - 1_000) }],
  ])(
    "doesn't sign or spend the budget for a %s charge",
    async (_, overrides) => {
      const { build, charge, signSpy, budget, blockhashSpy } = await setup({
        charge: pendingCharge(overrides),
      });

      expect(await build(PAYER, charge.reference)).toMatchObject({
        ok: false,
        error: "charge_not_payable",
      });
      expect(signSpy).not.toHaveBeenCalled();
      expect(budget).not.toHaveBeenCalled();
      expect(blockhashSpy).not.toHaveBeenCalled();
    },
  );

  it("doesn't sign or spend the budget for an unknown charge", async () => {
    const { build, signSpy, budget } = await setup();

    expect(await build(PAYER, createReference())).toEqual({
      ok: false,
      error: "charge_not_found",
    });
    expect(signSpy).not.toHaveBeenCalled();
    expect(budget).not.toHaveBeenCalled();
  });

  it("doesn't sign or spend the budget for an invalid charge", async () => {
    const { build, charge, signSpy, budget } = await setup({
      charge: pendingCharge({ merchant: PAYER }),
    });

    expect(await build(PAYER, charge.reference)).toMatchObject({
      ok: false,
      error: "invalid_charge",
    });
    expect(signSpy).not.toHaveBeenCalled();
    expect(budget).not.toHaveBeenCalled();
  });

  it("refuses a merchant that isn't registered, without signing or spending the budget", async () => {
    const { build, charge, signSpy, budget, blockhashSpy } = await setup({
      findMerchant: () =>
        Promise.resolve({
          ok: false,
          error: "not_a_merchant",
          reason: "missing",
        }),
    });

    expect(await build(PAYER, charge.reference)).toEqual({
      ok: false,
      error: "merchant_not_registered",
      merchant: MERCHANT,
      reason: "missing",
    });
    expect(signSpy).not.toHaveBeenCalled();
    expect(budget).not.toHaveBeenCalled();
    expect(blockhashSpy).not.toHaveBeenCalled();
  });

  it("answers rpc_unavailable when the registry can't be read", async () => {
    const cause = new Error("fetch failed");
    const { build, charge, signSpy, budget } = await setup({
      findMerchant: () =>
        Promise.resolve({ ok: false, error: "rpc_unavailable", cause }),
    });

    expect(await build(PAYER, charge.reference)).toEqual({
      ok: false,
      error: "rpc_unavailable",
      cause,
    });
    expect(signSpy).not.toHaveBeenCalled();
    expect(budget).not.toHaveBeenCalled();
  });

  it("answers rate_limited when the global budget is exhausted, without signing", async () => {
    const { build, charge, signSpy, blockhashSpy } = await setup({
      sponsorBudget: () => ({ ok: false, retryAfter: 3 }),
    });

    expect(await build(PAYER, charge.reference)).toEqual({
      ok: false,
      error: "rate_limited",
      retryAfter: 3,
    });
    expect(signSpy).not.toHaveBeenCalled();
    expect(blockhashSpy).not.toHaveBeenCalled();
  });

  it("spends the budget once per sponsored payment", async () => {
    const { build, charge, budget } = await setup();

    await build(PAYER, charge.reference);

    expect(budget).toHaveBeenCalledTimes(1);
  });

  it("answers rpc_unavailable when the blockhash fails, without signing", async () => {
    const cause = new Error("fetch failed");
    const { build, charge, signSpy } = await setup({
      getLatestBlockhash: () => Promise.reject(cause),
    });

    expect(await build(PAYER, charge.reference)).toEqual({
      ok: false,
      error: "rpc_unavailable",
      cause,
    });
    expect(signSpy).not.toHaveBeenCalled();
  });

  it("answers sponsor_unavailable when the signer fails", async () => {
    const cause = new Error("KMS down");
    const { build, charge } = await setup({
      signTransactions: () => Promise.reject(cause),
    });

    expect(await build(PAYER, charge.reference)).toEqual({
      ok: false,
      error: "sponsor_unavailable",
      reason: "signing_failed",
      cause,
    });
  });

  it("answers sponsor_unavailable when the signer returns no signature", async () => {
    const { build, charge } = await setup({
      signTransactions: () => Promise.resolve([{}]),
    });

    expect(await build(PAYER, charge.reference)).toMatchObject({
      ok: false,
      error: "sponsor_unavailable",
      reason: "signing_failed",
    });
  });

  // `check_failed` can't be reached from here: the builder passes the same
  // fee payer and payer to the transaction and to the check, so it only fails
  // if `buildPaymentTransaction` changes. `findSponsoringProblem` has its own tests.
});
