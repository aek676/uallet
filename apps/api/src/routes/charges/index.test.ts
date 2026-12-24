import {
  type Address,
  address,
  getBase58Decoder,
  type MaybeEncodedAccount,
  signature,
} from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { MAX_CONCEPT_LENGTH } from "@repo/payments/charge";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { getMerchantAttestationAddress } from "@repo/payments/merchant-registry";
import { createReference } from "@repo/payments/reference";
import { parseChargeLink } from "@repo/payments/solana-pay";
import { merchantAttestationAccount } from "@repo/payments/testing/merchant-attestation";
import { paymentFixture } from "@repo/payments/testing/payment-fixtures";

import { createMerchantLookup } from "#/lib/merchant-lookup";
import type { RateLimit } from "#/lib/rate-limit";
import { createSessionTokens, type SessionTokens } from "#/lib/session-token";
import type { FetchAccount, GetFinalizedTransaction } from "#/lib/solana-rpc";
import { inOrder, repeat } from "#/lib/testing/in-order";
import { spyOnRequestLogs } from "#/lib/testing/log-spy";
import { merchantAuth } from "#/plugins/merchant-auth";
import { createRateLimiters, rateLimit } from "#/plugins/rate-limit";
import { chargesRoutes } from "#/routes/charges/index";
import { createChargesService } from "#/routes/charges/service";
import { createMemoryChargesRepository } from "#/routes/charges/testing/memory-repository";

const MERCHANT = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
const OTHER_MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const NAME = "Cafetería Central";
const ENDPOINT = "http://localhost:5177/pay";
const NOW = new Date("2026-12-02T12:00:00.000Z");
const FIFTEEN_MINUTES = 15 * 60_000;
const SIGNATURE = signature(
  getBase58Decoder().decode(new Uint8Array(64).fill(7)),
);
const OTHER_SIGNATURE = signature(
  getBase58Decoder().decode(new Uint8Array(64).fill(8)),
);

let logs: ReturnType<typeof spyOnRequestLogs>;

beforeEach(() => {
  vi.setSystemTime(NOW);
  logs = spyOnRequestLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const after = (ms: number) => {
  vi.setSystemTime(new Date(NOW.getTime() + ms));
};

const MERCHANT_BY_ATTESTATION = new Map(
  await Promise.all(
    [MERCHANT, OTHER_MERCHANT].map(
      async (merchant) =>
        [await getMerchantAttestationAddress(merchant), merchant] as const,
    ),
  ),
);

/** Both merchants are registered, named `NAME`. */
const fetchAccount: FetchAccount = (attestation) => {
  const merchant = MERCHANT_BY_ATTESTATION.get(attestation);
  const account: MaybeEncodedAccount =
    merchant === undefined
      ? { exists: false, address: attestation }
      : merchantAttestationAccount({
          merchant,
          address: attestation,
          name: NAME,
        });
  return Promise.resolve(account);
};

const Created = z.object({
  reference: z.string(),
  link: z.string(),
  expiresAt: z.string(),
});
const WithLink = z.object({ link: z.string() });

type MakeAppOptions = {
  limit?: RateLimit;
  reportPaymentLimit?: RateLimit;
  createReference?: () => Address;
  getTransaction?: GetFinalizedTransaction;
};

/** The feature as `src/app.ts` builds it, with charges in memory. */
function makeApp({
  limit,
  reportPaymentLimit,
  createReference: newReference = createReference,
  getTransaction = () => Promise.resolve(null),
}: MakeAppOptions = {}) {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sessions = createSessionTokens({ key, kind: "merchant" });
  const repository = createMemoryChargesRepository();
  const app = chargesRoutes({
    charges: createChargesService({
      charges: repository,
      token: PAYMENT_TOKEN,
      paymentRequestUrl: ENDPOINT,
      getTransaction,
      createReference: newReference,
    }),
    merchantAuth: merchantAuth({
      sessions,
      findMerchant: createMerchantLookup({ fetchAccount }),
    }),
    rateLimit: rateLimit(
      createRateLimiters({
        ...(limit === undefined ? {} : { charges: limit }),
        ...(reportPaymentLimit === undefined
          ? {}
          : { reportPayment: reportPaymentLimit }),
      }),
    ),
  });
  return { app, key, sessions, repository };
}

type Setup = ReturnType<typeof makeApp>;

async function call(
  { app, sessions }: Setup,
  method: "GET" | "POST",
  path: string,
  {
    body,
    signer = sessions,
    as = MERCHANT,
  }: { body?: unknown; signer?: SessionTokens; as?: Address } = {},
) {
  const headers = new Headers({
    authorization: `Bearer ${(await signer.sign(as)).token}`,
  });
  if (body !== undefined) headers.set("content-type", "application/json");
  const response = await app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const responseBody: unknown = await response.json();
  return {
    status: response.status,
    headers: response.headers,
    body: responseBody,
  };
}

const create = (setup: Setup, body: unknown, options = {}) =>
  call(setup, "POST", "/charges", { body, ...options });

async function createdReference(
  setup: Setup,
  { concept, amount = "1200000" }: { concept?: string; amount?: string } = {},
) {
  const { status, body } = await create(setup, {
    amount,
    ...(concept === undefined ? {} : { concept }),
  });
  if (status !== 200) throw new Error(`Couldn't create a charge: ${status}`);
  return Created.parse(body).reference;
}

const cancel = (setup: Setup, reference: string, options = {}) =>
  call(setup, "POST", `/charges/${reference}/cancel`, options);

const report = (
  setup: Setup,
  reference: string,
  body: unknown = { signature: paymentFixture.signature },
  options: { as?: Address; signer?: SessionTokens } = {},
) => call(setup, "POST", `/charges/${reference}/payment`, { body, ...options });

const FIXTURE_REFERENCE = paymentFixture.reference[0];

/** A setup that makes the fixture's charge and serves its transaction. */
function fixtureSetup(
  transaction: Awaited<
    ReturnType<GetFinalizedTransaction>
  > = paymentFixture.transaction,
) {
  const getTransaction = vi.fn<GetFinalizedTransaction>(() =>
    Promise.resolve(transaction),
  );
  const setup = makeApp({
    createReference: () => FIXTURE_REFERENCE,
    getTransaction,
  });
  return { setup, getTransaction };
}

async function createFixtureCharge(
  setup: Setup,
  amount: bigint = paymentFixture.amount,
) {
  const reference = await createdReference(setup, {
    amount: amount.toString(),
  });
  return { reference, amount };
}

/** The fixture's transaction with its `meta.err` set. */
function failedFixtureTransaction() {
  const transaction = paymentFixture.transaction;
  return {
    ...transaction,
    meta: {
      ...transaction.meta,
      err: { InstructionError: [2, "Custom"] },
    },
  };
}

const PAID_AT = new Date(Number(paymentFixture.transaction.blockTime) * 1000);

describe("POST /charges", () => {
  it("stores a pending charge for 15 minutes and returns its link", async () => {
    const setup = makeApp();
    const { status, body } = await create(setup, {
      amount: "1200000",
      concept: "  Café con leche ",
    });

    expect(status).toBe(200);
    const { reference, link, expiresAt } = Created.parse(body);
    expect(expiresAt).toBe(new Date(NOW.getTime() + FIFTEEN_MINUTES).toJSON());
    expect(link).toBe(
      `solana:${encodeURIComponent(`${ENDPOINT}/${reference}`)}`,
    );
    expect(parseChargeLink(link, ENDPOINT)).toBe(reference);
    expect(logs.info).toHaveBeenCalledWith(
      { address: MERCHANT, reference, amount: "1200000" },
      "Charge created",
    );
  });

  it("returns a link that names only the charge", async () => {
    const { body } = await create(makeApp(), {
      amount: "1200000",
      concept: "Café con leche",
    });
    const { link } = Created.parse(body);

    expect(link).not.toContain("recipient");
    expect(link).not.toContain("amount");
    expect(link).not.toContain("spl-token");
    expect(link).not.toContain("Cafeter");
  });

  it("stores a blank concept as none", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup, { concept: "   " });
    const { body } = await call(setup, "GET", `/charges/${reference}`);
    expect(body).not.toHaveProperty("concept");
    expect(parseChargeLink(WithLink.parse(body).link, ENDPOINT)).toBe(
      reference,
    );
  });

  it("makes a new reference for every charge", async () => {
    const setup = makeApp();
    expect(await createdReference(setup)).not.toBe(
      await createdReference(setup),
    );
  });

  it.each([
    ["zero", { amount: "0" }, "invalid_amount"],
    ["3 decimals", { amount: "1234000" }, "invalid_amount"],
    ["over €100", { amount: "100010000" }, "invalid_amount"],
    [
      "a concept too long",
      { amount: "1200000", concept: "a".repeat(MAX_CONCEPT_LENGTH + 1) },
      "invalid_concept",
    ],
    ["a decimal amount", { amount: "1.20" }, "invalid_body"],
    ["a number", { amount: 1_200_000 }, "invalid_body"],
    ["no amount", { concept: "Café" }, "invalid_body"],
    ["a huge amount", { amount: "1".repeat(19) }, "invalid_body"],
  ])("rejects %s", async (_, body, error) => {
    expect(await create(makeApp(), body)).toMatchObject({
      status: 400,
      body: { error },
    });
  });

  it("accepts exactly €100 and a concept of the maximum length", async () => {
    expect(
      await create(makeApp(), {
        amount: "100000000",
        concept: "a".repeat(MAX_CONCEPT_LENGTH),
      }),
    ).toMatchObject({ status: 200 });
  });

  it("is rate-limited per merchant", async () => {
    const setup = makeApp({ limit: { burst: 2, refillMs: 60_000 } });
    const body = { amount: "1200000" };
    await create(setup, body);
    await create(setup, body);

    const limited = await create(setup, body);
    expect(limited).toMatchObject({
      status: 429,
      body: { error: "rate_limited" },
    });
    expect(limited.headers.get("retry-after")).toBe("60");
    expect(await create(setup, body, { as: OTHER_MERCHANT })).toMatchObject({
      status: 200,
    });
  });
});

describe("GET /charges/:reference", () => {
  it("returns the merchant's charge", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup, { concept: "Bocadillo" });
    const { status, body } = await call(setup, "GET", `/charges/${reference}`);

    expect(status).toBe(200);
    expect(body).toStrictEqual({
      reference,
      amount: "1200000",
      mint: PAYMENT_TOKEN.mint,
      concept: "Bocadillo",
      status: "pending",
      createdAt: NOW.toJSON(),
      expiresAt: new Date(NOW.getTime() + FIFTEEN_MINUTES).toJSON(),
      link: expect.stringMatching(/^solana:http/) as unknown,
    });
  });

  it("shows a pending charge as expired after 15 minutes", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);

    after(FIFTEEN_MINUTES - 1);
    expect(await call(setup, "GET", `/charges/${reference}`)).toMatchObject({
      body: { status: "pending" },
    });
    after(FIFTEEN_MINUTES);
    expect(await call(setup, "GET", `/charges/${reference}`)).toMatchObject({
      body: { status: "expired" },
    });
  });

  it("shows a paid charge with its payment", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);
    const paidAt = new Date(NOW.getTime() + 60_000);
    await setup.repository.markPaid(address(reference), SIGNATURE, paidAt);

    expect(await call(setup, "GET", `/charges/${reference}`)).toMatchObject({
      body: {
        status: "paid",
        paidSignature: SIGNATURE,
        paidAt: paidAt.toJSON(),
      },
    });
  });

  it("shows a charge paid after it expired as paid, not expired", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);
    const paidAt = new Date(NOW.getTime() + FIFTEEN_MINUTES + 30_000);
    after(FIFTEEN_MINUTES + 60_000);
    await setup.repository.markPaid(address(reference), SIGNATURE, paidAt);

    expect(await call(setup, "GET", `/charges/${reference}`)).toMatchObject({
      body: {
        status: "paid",
        paidSignature: SIGNATURE,
        paidAt: paidAt.toJSON(),
      },
    });
  });

  it("shows a cancelled charge that was paid anyway as paid", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);
    await cancel(setup, reference);
    await setup.repository.markPaid(address(reference), SIGNATURE, NOW);

    expect(await call(setup, "GET", `/charges/${reference}`)).toMatchObject({
      body: { status: "paid", paidSignature: SIGNATURE },
    });
    expect(await cancel(setup, reference)).toMatchObject({
      status: 409,
      body: { error: "charge_not_cancellable", status: "paid" },
    });
  });

  it.each([
    ["another merchant's charge", "other"],
    ["an unknown reference", "unknown"],
    ["a reference that isn't an address", "malformed"],
  ])("answers 404 to %s", async (_, kind) => {
    const setup = makeApp();
    const references: Record<string, string> = {
      other: await createdReference(setup),
      unknown: createReference(),
      malformed: "not-an-address",
    };
    const as = kind === "other" ? OTHER_MERCHANT : MERCHANT;
    expect(
      await call(setup, "GET", `/charges/${references[kind] ?? ""}`, { as }),
    ).toMatchObject({ status: 404, body: { error: "charge_not_found" } });
  });
});

describe("POST /charges/:reference/cancel", () => {
  it("cancels a pending charge, once", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);

    expect(await cancel(setup, reference)).toMatchObject({
      status: 200,
      body: { reference, status: "cancelled" },
    });
    expect(logs.info).toHaveBeenCalledWith(
      { address: MERCHANT, reference },
      "Charge cancelled",
    );
    expect(await cancel(setup, reference)).toStrictEqual(
      expect.objectContaining({
        status: 409,
        body: { error: "charge_not_cancellable", status: "cancelled" },
      }),
    );
  });

  it("can't cancel an expired charge", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);
    after(FIFTEEN_MINUTES);
    expect(await cancel(setup, reference)).toMatchObject({
      status: 409,
      body: { error: "charge_not_cancellable", status: "expired" },
    });
  });

  it("can't cancel a paid charge", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);
    await setup.repository.markPaid(address(reference), SIGNATURE, NOW);
    expect(await cancel(setup, reference)).toMatchObject({
      status: 409,
      body: { error: "charge_not_cancellable", status: "paid" },
    });
  });

  it("answers 404 to another merchant's charge, and leaves it pending", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);
    expect(
      await cancel(setup, reference, { as: OTHER_MERCHANT }),
    ).toMatchObject({ status: 404, body: { error: "charge_not_found" } });
    expect(await call(setup, "GET", `/charges/${reference}`)).toMatchObject({
      body: { status: "pending" },
    });
  });
});

describe("POST /charges/:reference/payment", () => {
  it("marks the charge paid with the transaction's signature and blockTime", async () => {
    const { setup, getTransaction } = fixtureSetup();
    const { reference } = await createFixtureCharge(setup);

    const { status, body } = await report(setup, reference);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      reference,
      status: "paid",
      paidSignature: paymentFixture.signature,
      paidAt: PAID_AT.toJSON(),
    });
    expect(getTransaction).toHaveBeenCalledWith(paymentFixture.signature);
    expect(logs.info).toHaveBeenCalledWith(
      { address: MERCHANT, reference },
      "Charge paid",
    );
  });

  it("is idempotent: a paid charge answers without reading the transaction again", async () => {
    const { setup, getTransaction } = fixtureSetup();
    const { reference } = await createFixtureCharge(setup);

    await report(setup, reference);
    const { status, body } = await report(setup, reference);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      status: "paid",
      paidSignature: paymentFixture.signature,
    });
    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(logs.info).toHaveBeenCalledWith(
      { address: MERCHANT, reference },
      "Payment reported for an already paid charge",
    );
  });

  it("keeps the first signature when another one is reported", async () => {
    const { setup, getTransaction } = fixtureSetup();
    const { reference } = await createFixtureCharge(setup);
    await report(setup, reference);

    const { status, body } = await report(setup, reference, {
      signature: OTHER_SIGNATURE,
    });

    expect(status).toBe(200);
    expect(body).toMatchObject({
      status: "paid",
      paidSignature: paymentFixture.signature,
    });
    expect(getTransaction).toHaveBeenCalledTimes(1);
  });

  it("doesn't let one transaction pay two charges of the same merchant", async () => {
    const secondReference = createReference();
    const transaction = {
      ...paymentFixture.transaction,
      transaction: {
        ...paymentFixture.transaction.transaction,
        message: {
          ...paymentFixture.transaction.transaction.message,
          accountKeys: [
            ...paymentFixture.transaction.transaction.message.accountKeys,
            secondReference,
          ],
        },
      },
    };
    const setup = makeApp({
      getTransaction: () => Promise.resolve(transaction),
    });
    const charge = {
      reference: FIXTURE_REFERENCE,
      merchant: MERCHANT,
      amount: paymentFixture.amount,
      mint: PAYMENT_TOKEN.mint,
      message: null,
      created_at: NOW,
      expires_at: new Date(NOW.getTime() + FIFTEEN_MINUTES),
    };
    await setup.repository.insert(charge);
    await setup.repository.insert({ ...charge, reference: secondReference });

    expect(await report(setup, FIXTURE_REFERENCE)).toMatchObject({
      status: 200,
      body: { status: "paid" },
    });
    expect(await report(setup, secondReference)).toMatchObject({
      status: 409,
      body: { error: "payment_pays_another_charge" },
    });
    expect(
      await call(setup, "GET", `/charges/${secondReference}`),
    ).toMatchObject({ body: { status: "pending" } });
    expect(logs.info).toHaveBeenCalledWith(
      { address: MERCHANT, reference: secondReference },
      "Reported payment pays another charge",
    );
  });

  it("leaves the charge pending when the transaction pays another amount", async () => {
    const { setup, getTransaction } = fixtureSetup();
    await createFixtureCharge(setup, paymentFixture.amount + 10_000n);

    const { status, body } = await report(setup, FIXTURE_REFERENCE);

    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "pending" });
    expect(body).not.toHaveProperty("paidSignature");
    expect(getTransaction).toHaveBeenCalledTimes(1);
    expect(logs.info).toHaveBeenCalledWith(
      {
        address: MERCHANT,
        reference: FIXTURE_REFERENCE,
        reason: "wrong-amount",
      },
      "Reported payment doesn't pay the charge",
    );
  });

  it("leaves the charge pending when the transaction failed", async () => {
    const { setup } = fixtureSetup(failedFixtureTransaction());
    await createFixtureCharge(setup);

    const { status, body } = await report(setup, FIXTURE_REFERENCE);

    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "pending" });
    expect(logs.info).toHaveBeenCalledWith(
      { address: MERCHANT, reference: FIXTURE_REFERENCE, reason: "failed" },
      "Reported payment doesn't pay the charge",
    );
  });

  it("leaves the charge pending while the RPC doesn't have the transaction", async () => {
    const { setup } = fixtureSetup(null);
    await createFixtureCharge(setup);

    const { status, body } = await report(setup, FIXTURE_REFERENCE);

    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "pending" });
    expect(logs.info).toHaveBeenCalledWith(
      { address: MERCHANT, reference: FIXTURE_REFERENCE, reason: null },
      "Reported payment doesn't pay the charge",
    );
  });

  it("answers 503 when the transaction can't be read", async () => {
    const cause = new Error("fetch failed");
    const getTransaction = vi.fn<GetFinalizedTransaction>(() =>
      Promise.reject(cause),
    );
    const setup = makeApp({
      createReference: () => FIXTURE_REFERENCE,
      getTransaction,
    });
    await createFixtureCharge(setup);

    expect(await report(setup, FIXTURE_REFERENCE)).toMatchObject({
      status: 503,
      body: { error: "rpc_unavailable" },
    });
    expect(logs.warn).toHaveBeenCalledWith(
      { address: MERCHANT, err: cause },
      "Couldn't read the transaction",
    );
  });

  it.each([
    ["an unknown reference", "unknown"],
    ["another merchant's charge", "other"],
    ["a reference that isn't an address", "malformed"],
  ])("answers 404 to %s", async (_, kind) => {
    const { setup, getTransaction } = fixtureSetup();
    const references: Record<string, string> = {
      unknown: createReference(),
      other: await createdReference(setup),
      malformed: "not-an-address",
    };
    const as = kind === "other" ? OTHER_MERCHANT : MERCHANT;

    expect(
      await report(setup, references[kind] ?? "", undefined, { as }),
    ).toMatchObject({ status: 404, body: { error: "charge_not_found" } });
    expect(getTransaction).not.toHaveBeenCalled();
  });

  it.each([
    ["no signature", {}],
    ["a signature that isn't base58", { signature: "not-a-signature" }],
  ])("rejects a body with %s", async (_, body) => {
    const { setup, getTransaction } = fixtureSetup();
    const { reference } = await createFixtureCharge(setup);

    expect(await report(setup, reference, body)).toMatchObject({
      status: 400,
      body: { error: "invalid_body" },
    });
    expect(getTransaction).not.toHaveBeenCalled();
  });

  it("marks a cancelled charge paid", async () => {
    const { setup } = fixtureSetup();
    const { reference } = await createFixtureCharge(setup);
    await cancel(setup, reference);

    expect(await report(setup, reference)).toMatchObject({
      status: 200,
      body: {
        status: "paid",
        paidSignature: paymentFixture.signature,
        paidAt: PAID_AT.toJSON(),
      },
    });
  });

  it("marks a charge paid after it expires", async () => {
    const { setup } = fixtureSetup();
    const { reference } = await createFixtureCharge(setup);
    after(FIFTEEN_MINUTES);

    expect(await report(setup, reference)).toMatchObject({
      status: 200,
      body: {
        status: "paid",
        paidSignature: paymentFixture.signature,
        paidAt: PAID_AT.toJSON(),
      },
    });
  });

  it("is rate-limited per merchant", async () => {
    const limited = makeApp({
      createReference: () => FIXTURE_REFERENCE,
      getTransaction: () => Promise.resolve(paymentFixture.transaction),
      reportPaymentLimit: { burst: 2, refillMs: 60_000 },
    });
    await createFixtureCharge(limited);

    const results = await inOrder(
      repeat(3, () => report(limited, FIXTURE_REFERENCE)),
    );
    expect(results.map(({ status }) => status)).toEqual([200, 200, 429]);
    expect(results.at(-1)?.headers.get("retry-after")).toBe("60");
    expect(
      await report(limited, FIXTURE_REFERENCE, undefined, {
        as: OTHER_MERCHANT,
      }),
    ).toMatchObject({ status: 404 });
  });
});

describe("sessions", () => {
  it("refuses a wallet session, though it's signed with the same key", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);
    const signer = createSessionTokens({ key: setup.key, kind: "wallet" });
    const results = await Promise.all([
      create(setup, { amount: "1200000" }, { signer }),
      call(setup, "GET", `/charges/${reference}`, { signer }),
      cancel(setup, reference, { signer }),
      report(setup, reference, undefined, { signer }),
    ]);
    expect(results.map(({ status, body }) => ({ status, body }))).toEqual(
      Array.from({ length: 4 }, () => ({
        status: 401,
        body: { error: "invalid_session" },
      })),
    );
  });
});

/**
 * Charges made a millisecond apart from `NOW`, oldest first: straight into the
 * repository, past the limit on creating them.
 */
async function insertCharges(setup: Setup, count: number) {
  const references = Array.from({ length: count }, () => createReference());
  await Promise.all(
    references.map((reference, index) =>
      setup.repository.insert({
        reference,
        merchant: MERCHANT,
        amount: 1_200_000n,
        mint: PAYMENT_TOKEN.mint,
        message: null,
        created_at: new Date(NOW.getTime() + index),
        expires_at: new Date(NOW.getTime() + FIFTEEN_MINUTES),
      }),
    ),
  );
  return references;
}

const Listed = z.object({
  charges: z.array(z.object({ reference: z.string(), status: z.string() })),
  next: z.string().optional(),
});

/** From `NOW`, when the setup's charges are made. */
const list = (setup: Setup, query = "", options = {}) =>
  call(setup, "GET", `/charges?from=${NOW.toJSON()}${query}`, options);

async function listedReferences(setup: Setup, query = "") {
  const { status, body } = await list(setup, query);
  if (status !== 200) throw new Error(`Couldn't list the charges: ${status}`);
  return Listed.parse(body).charges.map((charge) => charge.reference);
}

describe("GET /charges", () => {
  it("returns the merchant's charges since `from`, newest first", async () => {
    const setup = makeApp();
    const first = await createdReference(setup);
    after(1000);
    const second = await createdReference(setup, { concept: "Bocadillo" });
    const { body: charge } = await call(setup, "GET", `/charges/${second}`);

    const { status, body } = await list(setup);

    expect(status).toBe(200);
    expect(Listed.parse(body).charges.map((c) => c.reference)).toStrictEqual([
      second,
      first,
    ]);
    expect(body).not.toHaveProperty("next");
    expect(body).toMatchObject({ charges: [charge, {}] });
    expect(
      await call(
        setup,
        "GET",
        `/charges?from=${new Date(NOW.getTime() + 1).toJSON()}`,
      ),
    ).toMatchObject({ body: { charges: [{ reference: second }] } });
  });

  it("never shows another merchant's charges", async () => {
    const setup = makeApp();
    await createdReference(setup);
    const { body } = await list(setup, "", { as: OTHER_MERCHANT });
    expect(body).toStrictEqual({ charges: [] });
  });

  it("pages through more than 50 charges with `next`", async () => {
    const setup = makeApp();
    const newest = (await insertCharges(setup, 51)).toReversed();

    const first = Listed.parse((await list(setup)).body);
    expect(first.charges.map((c) => c.reference)).toStrictEqual(
      newest.slice(0, 50),
    );
    expect(first.next).toBe(newest[49]);

    const second = Listed.parse(
      (await list(setup, `&before=${first.next ?? ""}`)).body,
    );
    expect(second.charges.map((c) => c.reference)).toStrictEqual(
      newest.slice(50),
    );
    expect(second.next).toBeUndefined();
  });

  it("has no `next` with exactly 50 charges", async () => {
    const setup = makeApp();
    await insertCharges(setup, 50);
    const { body } = await list(setup);
    expect(Listed.parse(body).charges).toHaveLength(50);
    expect(body).not.toHaveProperty("next");
  });

  it("lists every status when asked for none", async () => {
    const setup = makeApp();
    const paid = await createdReference(setup);
    await setup.repository.markPaid(address(paid), SIGNATURE, NOW);
    after(1000);
    const pending = await createdReference(setup);

    expect(await listedReferences(setup)).toStrictEqual([pending, paid]);
  });

  it("filters by status, expired included", async () => {
    const setup = makeApp();
    const expired = await createdReference(setup);
    after(FIFTEEN_MINUTES);
    const open = await createdReference(setup);

    expect(await listedReferences(setup, "&status=expired")).toStrictEqual([
      expired,
    ]);
    expect(await listedReferences(setup, "&status=pending")).toStrictEqual([
      open,
    ]);
    expect(await listedReferences(setup, "&status=paid")).toStrictEqual([]);
    expect(await list(setup, "&status=expired")).toMatchObject({
      body: { charges: [{ status: "expired" }] },
    });
  });

  it.each([
    ["no `from`", "/charges"],
    ["a `from` that isn't a date", "/charges?from=yesterday"],
    ["an unknown status", `/charges?from=${NOW.toJSON()}&status=lost`],
    [
      "a `before` that isn't a reference",
      `/charges?from=${NOW.toJSON()}&before=not-an-address`,
    ],
  ])("rejects %s", async (_, path) => {
    expect(await call(makeApp(), "GET", path)).toMatchObject({
      status: 400,
      body: { error: "invalid_query" },
    });
  });
});

const totals = (setup: Setup, options = {}) =>
  call(setup, "GET", `/charges/totals?from=${NOW.toJSON()}`, options);

describe("GET /charges/totals", () => {
  it("adds up the merchant's paid charges", async () => {
    const setup = makeApp();
    const first = await createdReference(setup, { amount: "1200000" });
    const second = await createdReference(setup, { amount: "2300000" });
    await createdReference(setup);
    await setup.repository.markPaid(address(first), SIGNATURE, NOW);
    await setup.repository.markPaid(address(second), OTHER_SIGNATURE, NOW);

    expect(await totals(setup)).toMatchObject({
      status: 200,
      body: { received: "3500000", payments: 2 },
    });
    expect(await totals(setup, { as: OTHER_MERCHANT })).toMatchObject({
      status: 200,
      body: { received: "0", payments: 0 },
    });
  });

  it.each([
    ["no `from`", "/charges/totals"],
    ["a `from` that isn't a date", "/charges/totals?from=yesterday"],
  ])("rejects %s", async (_, path) => {
    expect(await call(makeApp(), "GET", path)).toMatchObject({
      status: 400,
      body: { error: "invalid_query" },
    });
  });
});
