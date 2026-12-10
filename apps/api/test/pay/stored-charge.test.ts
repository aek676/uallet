import {
  type Address,
  address,
  blockhash,
  generateKeyPairSigner,
  getBase58Decoder,
  getBase64Encoder,
  getTransactionDecoder,
  signature,
} from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import { paymentFixture } from "@repo/payments/testing/payment-fixtures";
import { buildPaymentTransaction } from "@repo/payments/transfer";

import { RATE_LIMITS, type RateLimitName } from "#/config/rate-limits";
import type { Db } from "#/lib/db/index";
import { migrateToLatest } from "#/lib/db/migrations";
import type { FeePayer } from "#/lib/fee-payer";
import type { FindMerchant } from "#/lib/merchant-lookup";
import type { RateLimit } from "#/lib/rate-limit";
import { createSessionTokens, type SessionTokens } from "#/lib/session-token";
import type {
  GetFinalizedTransaction,
  GetLatestBlockhash,
} from "#/lib/solana-rpc";
import { inOrder, repeat } from "#/lib/testing/in-order";
import { spyOnRequestLogs } from "#/lib/testing/log-spy";
import {
  createChargeBudget,
  createRateLimiters,
  createSponsorBudget,
  rateLimit,
} from "#/plugins/rate-limit";
import { sessionAuth } from "#/plugins/session-auth";
import type { NewCharge } from "#/routes/charges/repository";
import { createChargesRepository } from "#/routes/charges/repository";
import { createChargesService } from "#/routes/charges/service";
import { payRoutes } from "#/routes/pay/index";
import {
  createChargeReader,
  createStoredPaymentBuilder,
} from "#/routes/pay/service";
import { createTestDatabase } from "#test/database";

const PAYER = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const OTHER_PAYER = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const NAME = "Cafetería Central";
const NOW = new Date("2026-12-02T12:00:00.000Z");
const FIFTEEN_MINUTES = 15 * 60_000;
const LIFETIME = {
  blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
  lastValidBlockHeight: 123_456_789n,
};
const PAID_SIGNATURE = signature(
  getBase58Decoder().decode(new Uint8Array(64).fill(7)),
);

let logs: ReturnType<typeof spyOnRequestLogs>;
let db: Db;
let feePayer: FeePayer;

async function migratedDatabase(): Promise<Db> {
  const database = await createTestDatabase();
  const { error } = await migrateToLatest(database);
  if (error !== undefined) {
    throw new Error("Couldn't migrate the test database", { cause: error });
  }
  return database;
}

beforeEach(async () => {
  vi.setSystemTime(NOW);
  logs = spyOnRequestLogs();
  db = await migratedDatabase();
  feePayer = await generateKeyPairSigner();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function newCharge(overrides: Partial<NewCharge> = {}): NewCharge {
  return {
    reference: createReference(),
    merchant: MERCHANT,
    amount: 1_200_000n,
    mint: PAYMENT_TOKEN.mint,
    message: "Café con leche",
    created_at: NOW,
    expires_at: new Date(NOW.getTime() + FIFTEEN_MINUTES),
    ...overrides,
  };
}

/** Stores a charge the way the merchant's route does, and returns it. */
async function stored(
  charges: ReturnType<typeof createChargesRepository>,
  overrides: Partial<NewCharge> = {},
): Promise<NewCharge> {
  const charge = newCharge(overrides);
  await charges.insert(charge);
  return charge;
}

type MakeAppOptions = {
  getLatestBlockhash?: GetLatestBlockhash;
  getTransaction?: GetFinalizedTransaction;
  findMerchant?: FindMerchant;
  limits?: Partial<Record<RateLimitName, RateLimit>>;
};

const allMerchantsRegistered: FindMerchant = () =>
  Promise.resolve({ ok: true, merchant: { address: MERCHANT, name: NAME } });

/** The feature as `src/app.ts` builds it, over the test database. */
function makeApp({
  getLatestBlockhash = () => Promise.resolve(LIFETIME),
  getTransaction = () => Promise.resolve(null),
  findMerchant = allMerchantsRegistered,
  limits,
}: MakeAppOptions = {}) {
  const charges = createChargesRepository(db);
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sessions = createSessionTokens({ key, kind: "wallet" });
  const limiters = createRateLimiters(limits ?? {});
  const chargesService = createChargesService({
    charges,
    token: PAYMENT_TOKEN,
    paymentRequestUrl: "http://localhost/pay",
    getTransaction,
  });
  const app = payRoutes({
    buildStoredPayment: createStoredPaymentBuilder({
      charges,
      getLatestBlockhash,
      token: PAYMENT_TOKEN,
      findMerchant,
      feePayer,
      sponsorBudget: createSponsorBudget(limiters),
    }),
    readCharge: createChargeReader({ charges, findMerchant }),
    reportPayment: chargesService.reportPayment,
    sessionAuth: sessionAuth(sessions),
    rateLimit: rateLimit(limiters),
    chargeBudget: createChargeBudget(limiters),
  });
  return { app, sessions, key, charges };
}

type Setup = ReturnType<typeof makeApp>;
type CallOptions = {
  signer?: SessionTokens;
  session?: Address | null;
};

async function call(
  { app, sessions }: Setup,
  method: "GET" | "POST",
  path: string,
  {
    body,
    signer = sessions,
    session = PAYER,
  }: CallOptions & { body?: unknown } = {},
) {
  const headers = new Headers();
  if (session !== null) {
    const { token } = await signer.sign(session);
    headers.set("authorization", `Bearer ${token}`);
  }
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

const get = (setup: Setup, reference: string, options: CallOptions = {}) =>
  call(setup, "GET", `/pay/${reference}`, options);

function pay(
  setup: Setup,
  reference: string,
  options: CallOptions & { account?: string } = {},
) {
  const { account = PAYER, ...rest } = options;
  return call(setup, "POST", `/pay/${reference}`, {
    ...rest,
    body: { account },
  });
}

const Transaction = z.strictObject({
  transaction: z.string(),
  lastValidBlockHeight: z.string(),
});
const PayResponse = Transaction;

describe("GET /pay/:reference", () => {
  it("serves the stored charge and the merchant's attested name", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges);
    const { status, body } = await get(setup, charge.reference);

    expect(status).toBe(200);
    expect(body).toStrictEqual({
      reference: charge.reference,
      recipient: MERCHANT,
      amount: "1200000",
      splToken: PAYMENT_TOKEN.mint,
      label: NAME,
      message: "Café con leche",
      status: "pending",
      expiresAt: charge.expires_at.toISOString(),
    });
  });

  it("leaves out the concept when the charge has none", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges, { message: null });
    const { body } = await get(setup, charge.reference);

    expect(body).not.toHaveProperty("message");
  });

  it("serves the charge without a label if the merchant isn't registered", async () => {
    const setup = makeApp({
      findMerchant: () =>
        Promise.resolve({
          ok: false,
          error: "not_a_merchant",
          reason: "missing",
        }),
    });
    const charge = await stored(setup.charges);
    const { status, body } = await get(setup, charge.reference);

    expect(status).toBe(200);
    expect(body).not.toHaveProperty("label");
    expect(logs.warn).toHaveBeenCalledWith(
      { merchant: MERCHANT, reason: "missing" },
      "The charge's merchant isn't registered",
    );
  });

  it("serves the charge without a label if the registry's RPC fails", async () => {
    const cause = new Error("fetch failed");
    const setup = makeApp({
      findMerchant: () =>
        Promise.resolve({ ok: false, error: "rpc_unavailable", cause }),
    });
    const charge = await stored(setup.charges);
    const { status, body } = await get(setup, charge.reference);

    expect(status).toBe(200);
    expect(body).not.toHaveProperty("label");
    expect(logs.warn).toHaveBeenCalledWith(
      { merchant: MERCHANT, err: cause },
      "Couldn't read the merchant registry",
    );
  });

  it("shows a pending charge as expired after its TTL", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges);
    vi.setSystemTime(charge.expires_at);

    expect(await get(setup, charge.reference)).toMatchObject({
      body: { status: "expired" },
    });
  });

  it("serves a paid charge with its stored status", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges);
    await setup.charges.markPaid(charge.reference, PAID_SIGNATURE, NOW);

    expect(await get(setup, charge.reference)).toMatchObject({
      body: { status: "paid" },
    });
  });

  it("serves a cancelled charge with its stored status", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges);
    await setup.charges.cancel(charge.reference, MERCHANT, NOW);

    expect(await get(setup, charge.reference)).toMatchObject({
      body: { status: "cancelled" },
    });
  });

  it.each([
    ["an unknown reference", createReference()],
    ["a reference that isn't an address", "abc"],
  ])("answers 404 to %s", async (_, reference) => {
    const setup = makeApp();
    expect(await get(setup, reference)).toMatchObject({
      status: 404,
      body: { error: "charge_not_found" },
    });
  });

  it("needs a wallet session", async () => {
    const setup = makeApp();
    expect(
      await get(setup, createReference(), { session: null }),
    ).toMatchObject({
      status: 401,
      body: { error: "invalid_session" },
    });
  });

  it("doesn't take a merchant session", async () => {
    const setup = makeApp();
    const signer = createSessionTokens({ key: setup.key, kind: "merchant" });
    expect(
      await get(setup, createReference(), { signer, session: MERCHANT }),
    ).toMatchObject({
      status: 401,
      body: { error: "invalid_session" },
    });
  });

  it("is rate-limited per account", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges);
    const results = await inOrder(
      repeat(RATE_LIMITS.readCharge.burst + 1, () =>
        get(setup, charge.reference),
      ),
    );

    expect(results.map(({ status }) => status)).toEqual([
      ...Array.from({ length: RATE_LIMITS.readCharge.burst }, () => 200),
      429,
    ]);
    expect(results.at(-1)?.headers.get("retry-after")).toBe("2");
    expect(logs.warn).toHaveBeenCalledWith(
      { address: PAYER, limit: "readCharge", retryAfter: 2 },
      "Rate limited",
    );
  });
});

describe("POST /pay/:reference", () => {
  it("builds the transaction from the stored charge", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges);
    const { status, body } = await pay(setup, charge.reference);

    expect(status).toBe(200);
    const { transaction } = Transaction.parse(body);
    const decoded = getTransactionDecoder().decode(
      getBase64Encoder().encode(transaction),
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
      authority: PAYER,
      token: PAYMENT_TOKEN,
      lifetime: LIFETIME,
    });
    expect(decoded.messageBytes).toEqual(expected.messageBytes);
    expect(decoded.signatures[PAYER]).toBeNull();
    expect(decoded.signatures[feePayer.address]).not.toBeNull();
    expect(PayResponse.parse(body).lastValidBlockHeight).toBe(
      LIFETIME.lastValidBlockHeight.toString(),
    );
    expect(logs.info).toHaveBeenCalledWith(
      {
        address: PAYER,
        recipient: MERCHANT,
        amount: "1200000",
        reference: [charge.reference],
        feePayer: feePayer.address,
      },
      "Payment sponsored",
    );
  });

  it("can be retried while the charge stays pending, with the same transaction", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges);

    const first = await pay(setup, charge.reference);
    const second = await pay(setup, charge.reference);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(Transaction.parse(second.body).transaction).toBe(
      Transaction.parse(first.body).transaction,
    );
  });

  it("answers 503 if the blockhash fails, and the next try works", async () => {
    const cause = new Error("fetch failed");
    let calls = 0;
    const getLatestBlockhash: GetLatestBlockhash = () => {
      calls += 1;
      return calls === 1 ? Promise.reject(cause) : Promise.resolve(LIFETIME);
    };
    const setup = makeApp({ getLatestBlockhash });
    const charge = await stored(setup.charges);

    expect(await pay(setup, charge.reference)).toMatchObject({
      status: 503,
      body: { error: "rpc_unavailable" },
    });
    expect(await pay(setup, charge.reference)).toMatchObject({ status: 200 });
    expect(logs.warn).toHaveBeenCalledWith(
      { address: PAYER, err: cause },
      "Couldn't read the latest blockhash",
    );
  });

  it("refuses a paid charge, before reading the blockhash", async () => {
    const getLatestBlockhash = vi.fn<GetLatestBlockhash>(() =>
      Promise.resolve(LIFETIME),
    );
    const setup = makeApp({ getLatestBlockhash });
    const charge = await stored(setup.charges);
    await setup.charges.markPaid(charge.reference, PAID_SIGNATURE, NOW);

    expect(await pay(setup, charge.reference)).toMatchObject({
      status: 409,
      body: { error: "charge_not_payable", status: "paid" },
    });
    expect(getLatestBlockhash).not.toHaveBeenCalled();
    expect(logs.info).toHaveBeenCalledWith(
      { address: PAYER, reference: charge.reference, status: "paid" },
      "Charge not payable",
    );
  });

  it("refuses a cancelled charge, before reading the blockhash", async () => {
    const getLatestBlockhash = vi.fn<GetLatestBlockhash>(() =>
      Promise.resolve(LIFETIME),
    );
    const setup = makeApp({ getLatestBlockhash });
    const charge = await stored(setup.charges);
    await setup.charges.cancel(charge.reference, MERCHANT, NOW);

    expect(await pay(setup, charge.reference)).toMatchObject({
      status: 409,
      body: { error: "charge_not_payable", status: "cancelled" },
    });
    expect(getLatestBlockhash).not.toHaveBeenCalled();
    expect(logs.info).toHaveBeenCalledWith(
      { address: PAYER, reference: charge.reference, status: "cancelled" },
      "Charge not payable",
    );
  });

  it("refuses an expired charge, before reading the blockhash", async () => {
    const getLatestBlockhash = vi.fn<GetLatestBlockhash>(() =>
      Promise.resolve(LIFETIME),
    );
    const setup = makeApp({ getLatestBlockhash });
    const charge = await stored(setup.charges);
    vi.setSystemTime(charge.expires_at);

    expect(await pay(setup, charge.reference)).toMatchObject({
      status: 409,
      body: { error: "charge_not_payable", status: "expired" },
    });
    expect(getLatestBlockhash).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown reference", createReference()],
    ["a reference that isn't an address", "abc"],
  ])(
    "answers 404 to %s, before reading the blockhash",
    async (_, reference) => {
      const getLatestBlockhash = vi.fn<GetLatestBlockhash>(() =>
        Promise.resolve(LIFETIME),
      );
      const setup = makeApp({ getLatestBlockhash });

      expect(await pay(setup, reference)).toMatchObject({
        status: 404,
        body: { error: "charge_not_found" },
      });
      expect(getLatestBlockhash).not.toHaveBeenCalled();
    },
  );

  it("only builds for the session's account, without reading the charge", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges);
    const findByReference = vi.spyOn(setup.charges, "findByReference");

    expect(
      await pay(setup, charge.reference, { account: OTHER_PAYER }),
    ).toMatchObject({
      status: 403,
      body: { error: "account_mismatch" },
    });
    expect(findByReference).not.toHaveBeenCalled();
    expect(logs.warn).toHaveBeenCalledWith(
      { address: PAYER, account: OTHER_PAYER },
      "Account mismatch",
    );
  });

  it("rejects an account that isn't an address", async () => {
    const setup = makeApp();
    expect(
      await pay(setup, createReference(), { account: "abc" }),
    ).toMatchObject({
      status: 400,
      body: { error: "invalid_body" },
    });
  });

  it("rejects a charge whose payer is the merchant", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges, { merchant: PAYER });

    expect(await pay(setup, charge.reference)).toMatchObject({
      status: 400,
      body: { error: "invalid_charge" },
    });
    expect(logs.info).toHaveBeenCalledWith(
      { address: PAYER, reason: "self-payment" },
      "Invalid charge",
    );
  });

  it("rejects a charge stored in another token", async () => {
    const setup = makeApp();
    const charge = await stored(setup.charges, { mint: createReference() });

    expect(await pay(setup, charge.reference)).toMatchObject({
      status: 400,
      body: { error: "invalid_charge" },
    });
    expect(logs.info).toHaveBeenCalledWith(
      { address: PAYER, reason: "wrong-token" },
      "Invalid charge",
    );
  });

  it("needs a wallet session", async () => {
    const setup = makeApp();
    expect(
      await pay(setup, createReference(), { session: null }),
    ).toMatchObject({
      status: 401,
      body: { error: "invalid_session" },
    });
  });

  it("doesn't take a merchant session", async () => {
    const setup = makeApp();
    const signer = createSessionTokens({ key: setup.key, kind: "merchant" });
    expect(
      await pay(setup, createReference(), { signer, session: MERCHANT }),
    ).toMatchObject({
      status: 401,
      body: { error: "invalid_session" },
    });
  });

  it("is rate-limited per account", async () => {
    const getLatestBlockhash = vi.fn<GetLatestBlockhash>(() =>
      Promise.resolve(LIFETIME),
    );
    const setup = makeApp({ getLatestBlockhash });
    const charge = await stored(setup.charges);
    const { burst } = RATE_LIMITS.payCharge;
    const results = await inOrder(
      repeat(burst + 1, () => pay(setup, charge.reference)),
    );

    expect(results.map(({ status }) => status)).toEqual([
      ...Array.from({ length: burst }, () => 200),
      429,
    ]);
    expect(results.at(-1)?.body).toStrictEqual({ error: "rate_limited" });
    expect(getLatestBlockhash).toHaveBeenCalledTimes(burst);
    expect(logs.warn).toHaveBeenCalledWith(
      { address: PAYER, limit: "payCharge", retryAfter: 6 },
      "Rate limited",
    );
  });

  it("limits how often one charge is built across accounts", async () => {
    const setup = makeApp({
      limits: {
        payCharge: { burst: 100, refillMs: 60_000 },
        buildsPerCharge: { burst: 1, refillMs: 30_000 },
      },
    });
    const charge = await stored(setup.charges);

    expect((await pay(setup, charge.reference)).status).toBe(200);
    const response = await pay(setup, charge.reference, {
      session: OTHER_PAYER,
      account: OTHER_PAYER,
    });

    expect(response.status).toBe(429);
    expect(response.body).toStrictEqual({ error: "rate_limited" });
    expect(response.headers.get("retry-after")).toBe("30");
    expect(logs.warn).toHaveBeenCalledWith(
      { address: OTHER_PAYER, limit: "buildsPerCharge", retryAfter: 30 },
      "Rate limited",
    );
  });

  it("doesn't spend a charge's build budget on a rejected payer", async () => {
    const setup = makeApp({
      limits: {
        payCharge: { burst: 100, refillMs: 60_000 },
        buildsPerCharge: { burst: 1, refillMs: 30_000 },
      },
    });
    const charge = await stored(setup.charges);

    expect(
      await pay(setup, charge.reference, { account: OTHER_PAYER }),
    ).toMatchObject({
      status: 403,
      body: { error: "account_mismatch" },
    });
    expect((await pay(setup, charge.reference)).status).toBe(200);
  });
});

/** The fixture's charge, stored as the merchant's route would. */
function fixtureCharge(setup: Setup, amount = paymentFixture.amount) {
  return stored(setup.charges, {
    reference: paymentFixture.reference[0],
    merchant: paymentFixture.recipient,
    amount,
  });
}

function report(setup: Setup, charge: NewCharge) {
  return call(setup, "POST", `/pay/${charge.reference}/payment`, {
    body: { signature: paymentFixture.signature },
  });
}

describe("POST /pay/:reference/payment", () => {
  const PAID_AT = new Date(Number(paymentFixture.transaction.blockTime) * 1000);

  it("marks the stored charge paid from the reported transaction", async () => {
    const getTransaction = vi.fn<GetFinalizedTransaction>(() =>
      Promise.resolve(paymentFixture.transaction),
    );
    const setup = makeApp({ getTransaction });
    const charge = await fixtureCharge(setup);

    const { status, body } = await report(setup, charge);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      reference: charge.reference,
      status: "paid",
    });
    expect(body).not.toHaveProperty("paidSignature");
    expect(body).not.toHaveProperty("paidAt");
    expect(getTransaction).toHaveBeenCalledWith(paymentFixture.signature);
    expect(await setup.charges.findByReference(charge.reference)).toMatchObject(
      {
        status: "paid",
        paid_signature: paymentFixture.signature,
        paid_at: PAID_AT,
      },
    );
    expect(logs.info).toHaveBeenCalledWith(
      { address: PAYER, reference: charge.reference },
      "Charge paid",
    );
  });

  it("is idempotent: re-reporting keeps the first payment", async () => {
    const getTransaction = vi.fn<GetFinalizedTransaction>(() =>
      Promise.resolve(paymentFixture.transaction),
    );
    const setup = makeApp({ getTransaction });
    const charge = await fixtureCharge(setup);

    await report(setup, charge);
    const { status, body } = await report(setup, charge);

    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "paid" });
    expect(body).not.toHaveProperty("paidSignature");
    expect(body).not.toHaveProperty("paidAt");
    expect(await setup.charges.findByReference(charge.reference)).toMatchObject(
      { paid_signature: paymentFixture.signature },
    );
    expect(getTransaction).toHaveBeenCalledTimes(1);
  });

  it("refuses to build a payment for a charge the report marked paid", async () => {
    const getLatestBlockhash = vi.fn<GetLatestBlockhash>(() =>
      Promise.resolve(LIFETIME),
    );
    const setup = makeApp({
      getLatestBlockhash,
      getTransaction: () => Promise.resolve(paymentFixture.transaction),
    });
    const charge = await fixtureCharge(setup);
    await report(setup, charge);

    expect(await pay(setup, charge.reference)).toMatchObject({
      status: 409,
      body: { error: "charge_not_payable", status: "paid" },
    });
    expect(getLatestBlockhash).not.toHaveBeenCalled();
  });

  it("leaves the charge pending when the transaction pays another amount", async () => {
    const setup = makeApp({
      getTransaction: () => Promise.resolve(paymentFixture.transaction),
    });
    const charge = await fixtureCharge(setup, paymentFixture.amount + 10_000n);

    const { status, body } = await report(setup, charge);

    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "pending" });
    expect(await setup.charges.findByReference(charge.reference)).toMatchObject(
      { status: "pending", paid_signature: null, paid_at: null },
    );
    expect(logs.info).toHaveBeenCalledWith(
      { address: PAYER, reference: charge.reference, reason: "wrong-amount" },
      "Reported payment doesn't pay the charge",
    );
  });
});
