import { address, getBase58Decoder, signature } from "@solana/kit";
import { beforeEach, expect, it } from "vitest";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";

import type {
  ChargesListQuery,
  ChargesRepository,
  ChargesTotalsQuery,
  NewCharge,
  StoredCharge,
} from "#/routes/charges/repository";

export type ChargesRepositoryFixture = {
  repository: ChargesRepository;
};

const MERCHANT = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
const OTHER_MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const CREATED_AT = new Date("2026-12-02T12:00:00.000Z");
const EXPIRES_AT = new Date("2026-12-02T12:15:00.000Z");
const BEFORE_EXPIRY = new Date("2026-12-02T12:14:59.999Z");
const AFTER_EXPIRY = new Date("2026-12-02T12:15:30.000Z");
const SIGNATURE = signature(
  getBase58Decoder().decode(new Uint8Array(64).fill(7)),
);
const OTHER_SIGNATURE = signature(
  getBase58Decoder().decode(new Uint8Array(64).fill(8)),
);

function newCharge(overrides: Partial<NewCharge> = {}): NewCharge {
  return {
    reference: createReference(),
    merchant: MERCHANT,
    amount: 1_200_000n,
    mint: PAYMENT_TOKEN.mint,
    message: "Café con leche",
    created_at: CREATED_AT,
    expires_at: EXPIRES_AT,
    ...overrides,
  };
}

/** The row a new charge becomes. */
function pending(charge: NewCharge): StoredCharge {
  return { ...charge, status: "pending", paid_signature: null, paid_at: null };
}

/**
 * What every `ChargesRepository` must do. Called inside a `describe`, with a
 * fresh, empty repository per test.
 */
export function chargesRepositoryContract(
  setup: () => Promise<ChargesRepositoryFixture>,
): void {
  let fixture: ChargesRepositoryFixture;

  beforeEach(async () => {
    fixture = await setup();
  });

  it("finds a charge it inserted, as pending", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    expect(
      await fixture.repository.find(charge.reference, MERCHANT),
    ).toStrictEqual(pending(charge));
  });

  it("keeps a charge without a concept without one", async () => {
    const charge = newCharge({ message: null });
    await fixture.repository.insert(charge);
    expect(
      await fixture.repository.find(charge.reference, MERCHANT),
    ).toStrictEqual(pending(charge));
  });

  it("keeps an amount over 2^53 exact", async () => {
    const charge = newCharge({ amount: 2n ** 62n + 1n });
    await fixture.repository.insert(charge);
    expect(
      (await fixture.repository.find(charge.reference, MERCHANT))?.amount,
    ).toBe(2n ** 62n + 1n);
  });

  it("finds nothing for an unknown reference", async () => {
    expect(
      await fixture.repository.find(createReference(), MERCHANT),
    ).toBeUndefined();
  });

  it("finds a charge by its reference, whoever asks", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    expect(
      await fixture.repository.findByReference(charge.reference),
    ).toStrictEqual(pending(charge));
  });

  it("finds nothing by an unknown reference, whoever asks", async () => {
    expect(
      await fixture.repository.findByReference(createReference()),
    ).toBeUndefined();
  });

  it("finds a cancelled charge by its reference", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    await fixture.repository.cancel(charge.reference, MERCHANT, BEFORE_EXPIRY);
    expect(
      await fixture.repository.findByReference(charge.reference),
    ).toStrictEqual({ ...pending(charge), status: "cancelled" });
  });

  it("finds a paid charge by its reference", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    await fixture.repository.markPaid(
      charge.reference,
      SIGNATURE,
      BEFORE_EXPIRY,
    );
    expect(
      await fixture.repository.findByReference(charge.reference),
    ).toStrictEqual({
      ...pending(charge),
      status: "paid",
      paid_signature: SIGNATURE,
      paid_at: BEFORE_EXPIRY,
    });
  });

  it("doesn't find another merchant's charge", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    expect(
      await fixture.repository.find(charge.reference, OTHER_MERCHANT),
    ).toBeUndefined();
  });

  it("refuses a second charge with the same reference", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    await expect(
      fixture.repository.insert(newCharge({ reference: charge.reference })),
    ).rejects.toThrow();
  });

  it("cancels a pending charge once", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    const cancelled = { ...pending(charge), status: "cancelled" };

    expect(
      await fixture.repository.cancel(
        charge.reference,
        MERCHANT,
        BEFORE_EXPIRY,
      ),
    ).toStrictEqual(cancelled);
    expect(
      await fixture.repository.cancel(
        charge.reference,
        MERCHANT,
        BEFORE_EXPIRY,
      ),
    ).toBeUndefined();
    expect(
      await fixture.repository.find(charge.reference, MERCHANT),
    ).toStrictEqual(cancelled);
  });

  it("doesn't cancel a charge once it expires", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    expect(
      await fixture.repository.cancel(charge.reference, MERCHANT, EXPIRES_AT),
    ).toBeUndefined();
    expect(
      (await fixture.repository.find(charge.reference, MERCHANT))?.status,
    ).toBe("pending");
  });

  it("doesn't cancel a paid charge", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    await fixture.repository.markPaid(
      charge.reference,
      SIGNATURE,
      BEFORE_EXPIRY,
    );

    expect(
      await fixture.repository.cancel(
        charge.reference,
        MERCHANT,
        BEFORE_EXPIRY,
      ),
    ).toBeUndefined();
    expect(
      await fixture.repository.find(charge.reference, MERCHANT),
    ).toStrictEqual({
      ...pending(charge),
      status: "paid",
      paid_signature: SIGNATURE,
      paid_at: BEFORE_EXPIRY,
    });
  });

  it("marks a pending charge paid and answers the row", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    const paid = {
      ...pending(charge),
      status: "paid",
      paid_signature: SIGNATURE,
      paid_at: BEFORE_EXPIRY,
    } as const;

    expect(
      await fixture.repository.markPaid(
        charge.reference,
        SIGNATURE,
        BEFORE_EXPIRY,
      ),
    ).toStrictEqual(paid);
    expect(
      await fixture.repository.find(charge.reference, MERCHANT),
    ).toStrictEqual(paid);
  });

  it("keeps the first payment when the charge is marked paid twice", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    await fixture.repository.markPaid(
      charge.reference,
      SIGNATURE,
      BEFORE_EXPIRY,
    );

    expect(
      await fixture.repository.markPaid(
        charge.reference,
        OTHER_SIGNATURE,
        AFTER_EXPIRY,
      ),
    ).toBeUndefined();
    expect(
      await fixture.repository.find(charge.reference, MERCHANT),
    ).toStrictEqual({
      ...pending(charge),
      status: "paid",
      paid_signature: SIGNATURE,
      paid_at: BEFORE_EXPIRY,
    });
  });

  it("doesn't let one transaction pay two charges of the same merchant", async () => {
    const charge = newCharge();
    const other = newCharge();
    await fixture.repository.insert(charge);
    await fixture.repository.insert(other);

    expect(
      await fixture.repository.markPaid(
        charge.reference,
        SIGNATURE,
        BEFORE_EXPIRY,
      ),
    ).toStrictEqual({
      ...pending(charge),
      status: "paid",
      paid_signature: SIGNATURE,
      paid_at: BEFORE_EXPIRY,
    });
    expect(
      await fixture.repository.markPaid(
        other.reference,
        SIGNATURE,
        BEFORE_EXPIRY,
      ),
    ).toBe("pays_another_charge");
    expect(
      await fixture.repository.find(other.reference, MERCHANT),
    ).toStrictEqual(pending(other));
  });

  it("lets one transaction pay charges of different merchants", async () => {
    const charge = newCharge();
    const other = newCharge({ merchant: OTHER_MERCHANT });
    await fixture.repository.insert(charge);
    await fixture.repository.insert(other);

    expect(
      await fixture.repository.markPaid(
        charge.reference,
        SIGNATURE,
        BEFORE_EXPIRY,
      ),
    ).toStrictEqual({
      ...pending(charge),
      status: "paid",
      paid_signature: SIGNATURE,
      paid_at: BEFORE_EXPIRY,
    });
    expect(
      await fixture.repository.markPaid(
        other.reference,
        SIGNATURE,
        BEFORE_EXPIRY,
      ),
    ).toStrictEqual({
      ...pending(other),
      status: "paid",
      paid_signature: SIGNATURE,
      paid_at: BEFORE_EXPIRY,
    });
  });

  it("lets one transaction pay only one of two charges reported at once", async () => {
    const charge = newCharge();
    const other = newCharge();
    await fixture.repository.insert(charge);
    await fixture.repository.insert(other);

    const results = await Promise.all([
      fixture.repository.markPaid(charge.reference, SIGNATURE, BEFORE_EXPIRY),
      fixture.repository.markPaid(other.reference, SIGNATURE, BEFORE_EXPIRY),
    ]);
    expect(
      results.filter((result) => result === "pays_another_charge"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result !== "pays_another_charge"),
    ).toHaveLength(1);
    const stored = await Promise.all([
      fixture.repository.find(charge.reference, MERCHANT),
      fixture.repository.find(other.reference, MERCHANT),
    ]);
    expect(stored.filter((row) => row?.status === "paid")).toHaveLength(1);
  });

  // The chain wins: cancelling and expiring are the API's own, a payment
  // isn't, and a transaction that's already signed can still land.
  it("marks a cancelled charge paid", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    await fixture.repository.cancel(charge.reference, MERCHANT, BEFORE_EXPIRY);
    const paid = {
      ...pending(charge),
      status: "paid",
      paid_signature: SIGNATURE,
      paid_at: BEFORE_EXPIRY,
    } as const;

    expect(
      await fixture.repository.markPaid(
        charge.reference,
        SIGNATURE,
        BEFORE_EXPIRY,
      ),
    ).toStrictEqual(paid);
    expect(
      await fixture.repository.find(charge.reference, MERCHANT),
    ).toStrictEqual(paid);
  });

  it("marks a charge paid after it expires", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    const paid = {
      ...pending(charge),
      status: "paid",
      paid_signature: SIGNATURE,
      paid_at: AFTER_EXPIRY,
    } as const;

    expect(
      await fixture.repository.markPaid(
        charge.reference,
        SIGNATURE,
        AFTER_EXPIRY,
      ),
    ).toStrictEqual(paid);
    expect(
      await fixture.repository.find(charge.reference, MERCHANT),
    ).toStrictEqual(paid);
  });

  it("marks nothing paid for an unknown reference", async () => {
    expect(
      await fixture.repository.markPaid(
        createReference(),
        SIGNATURE,
        BEFORE_EXPIRY,
      ),
    ).toBeUndefined();
  });

  it("doesn't cancel another merchant's charge", async () => {
    const charge = newCharge();
    await fixture.repository.insert(charge);
    expect(
      await fixture.repository.cancel(
        charge.reference,
        OTHER_MERCHANT,
        BEFORE_EXPIRY,
      ),
    ).toBeUndefined();
    expect(
      (await fixture.repository.find(charge.reference, MERCHANT))?.status,
    ).toBe("pending");
  });

  /** Inserts a charge created `seconds` after `CREATED_AT`. */
  async function insertAt(seconds: number, overrides: Partial<NewCharge> = {}) {
    const created = new Date(CREATED_AT.getTime() + seconds * 1000);
    const charge = newCharge({
      created_at: created,
      expires_at: new Date(created.getTime() + 15 * 60_000),
      ...overrides,
    });
    await fixture.repository.insert(charge);
    return charge;
  }

  /** `MERCHANT`'s charges since `CREATED_AT`, as references. */
  async function listed(query: Partial<ChargesListQuery> = {}) {
    const charges = await fixture.repository.list({
      merchant: MERCHANT,
      from: CREATED_AT,
      now: BEFORE_EXPIRY,
      limit: 10,
      ...query,
    });
    return charges.map((charge) => charge.reference);
  }

  const totals = (query: Partial<ChargesTotalsQuery> = {}) =>
    fixture.repository.totals({
      merchant: MERCHANT,
      from: CREATED_AT,
      mint: PAYMENT_TOKEN.mint,
      ...query,
    });

  let paidSoFar = 0;

  async function pay(charge: NewCharge) {
    paidSoFar += 1;
    const bytes = new Uint8Array(64).fill(9);
    bytes[63] = paidSoFar % 256;
    await fixture.repository.markPaid(
      charge.reference,
      signature(getBase58Decoder().decode(bytes)),
      BEFORE_EXPIRY,
    );
  }

  it("lists the merchant's charges, newest first", async () => {
    const first = await insertAt(1);
    const third = await insertAt(3);
    const second = await insertAt(2);
    await insertAt(4, { merchant: OTHER_MERCHANT });

    expect(await listed()).toStrictEqual([
      third.reference,
      second.reference,
      first.reference,
    ]);
  });

  it("lists whole rows", async () => {
    const charge = await insertAt(0);
    expect(
      await fixture.repository.list({
        merchant: MERCHANT,
        from: CREATED_AT,
        now: BEFORE_EXPIRY,
        limit: 10,
      }),
    ).toStrictEqual([pending(charge)]);
  });

  it("lists from `from` on, itself included", async () => {
    await insertAt(-1);
    const atFrom = await insertAt(0);
    expect(await listed()).toStrictEqual([atFrom.reference]);
  });

  it("lists `limit` charges at most", async () => {
    await insertAt(1);
    const second = await insertAt(2);
    const third = await insertAt(3);
    expect(await listed({ limit: 2 })).toStrictEqual([
      third.reference,
      second.reference,
    ]);
  });

  it("lists each status as it is at `now`", async () => {
    const open = await insertAt(3);
    // Expires exactly at `now`: expired.
    const expired = await insertAt(2, { expires_at: BEFORE_EXPIRY });
    const paid = await insertAt(1, { expires_at: BEFORE_EXPIRY });
    await pay(paid);
    const cancelled = await insertAt(0);
    await fixture.repository.cancel(cancelled.reference, MERCHANT, CREATED_AT);

    expect(await listed({ status: "pending" })).toStrictEqual([open.reference]);
    expect(await listed({ status: "expired" })).toStrictEqual([
      expired.reference,
    ]);
    expect(await listed({ status: "paid" })).toStrictEqual([paid.reference]);
    expect(await listed({ status: "cancelled" })).toStrictEqual([
      cancelled.reference,
    ]);
    expect(await listed()).toHaveLength(4);
  });

  it("lists the charges after `before`", async () => {
    const first = await insertAt(1);
    const second = await insertAt(2);
    const third = await insertAt(3);

    expect(await listed({ before: third.reference })).toStrictEqual([
      second.reference,
      first.reference,
    ]);
    expect(await listed({ before: first.reference })).toStrictEqual([]);
  });

  it("pages through charges created at the same instant, each once", async () => {
    const inserted = await Promise.all(
      Array.from({ length: 7 }, () => insertAt(1)),
    );
    const older = await insertAt(0);

    const first = await listed({ limit: 3 });
    const second = await listed({ limit: 3, before: first.at(-1) });
    const third = await listed({ limit: 3, before: second.at(-1) });
    const seen = [...first, ...second, ...third];

    expect(seen).toHaveLength(8);
    expect(new Set(seen)).toStrictEqual(
      new Set([...inserted, older].map((charge) => charge.reference)),
    );
    expect(seen.at(-1)).toBe(older.reference);
  });

  it("lists nothing after an unknown or another merchant's charge", async () => {
    await insertAt(0);
    const other = await insertAt(5, { merchant: OTHER_MERCHANT });

    expect(await listed({ before: createReference() })).toStrictEqual([]);
    expect(await listed({ before: other.reference })).toStrictEqual([]);
  });

  it("totals only the merchant's paid charges since `from`, in that mint", async () => {
    await pay(await insertAt(0, { amount: 100n }));
    await pay(await insertAt(1, { amount: 20n }));
    await pay(await insertAt(-1, { amount: 1000n }));
    await pay(await insertAt(2, { merchant: OTHER_MERCHANT }));
    await pay(await insertAt(3, { mint: OTHER_MERCHANT }));
    await insertAt(4);
    const cancelled = await insertAt(5);
    await fixture.repository.cancel(cancelled.reference, MERCHANT, CREATED_AT);

    expect(await totals()).toStrictEqual({ received: 120n, payments: 2 });
  });

  it("totals zero when there's nothing paid", async () => {
    await insertAt(0);
    expect(await totals()).toStrictEqual({ received: 0n, payments: 0 });
  });

  it("totals over 2^53 exactly", async () => {
    await pay(await insertAt(0, { amount: 2n ** 53n }));
    await pay(await insertAt(1, { amount: 1n }));
    expect(await totals()).toStrictEqual({
      received: 2n ** 53n + 1n,
      payments: 2,
    });
  });
}
