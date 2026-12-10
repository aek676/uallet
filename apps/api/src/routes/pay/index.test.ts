import { type Address, address, isAddress } from "@solana/kit";
import type { Selectable } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import { paymentFixture } from "@repo/payments/testing/payment-fixtures";
import { validatePayment } from "@repo/payments/validate-payment";

import { chargeStatusAt } from "#/lib/charge-status";
import type { ChargesTable } from "#/lib/db/schema";
import { createSessionTokens, type SessionTokens } from "#/lib/session-token";
import type { GetFinalizedTransaction } from "#/lib/solana-rpc";
import { spyOnRequestLogs } from "#/lib/testing/log-spy";
import {
  createChargeBudget,
  createRateLimiters,
  rateLimit,
} from "#/plugins/rate-limit";
import { sessionAuth } from "#/plugins/session-auth";
import { payRoutes } from "#/routes/pay/index";
import type {
  BuildStoredPayment,
  ReportedCharge,
  ReportPayment,
  ReportPaymentResult,
} from "#/routes/pay/service";

const PAYER = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const MERCHANT = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
const NOW = new Date("2026-12-02T12:00:00.000Z");

type StoredCharge = Selectable<ChargesTable>;

function pendingCharge(overrides: Partial<StoredCharge> = {}): StoredCharge {
  return {
    reference: paymentFixture.reference[0],
    merchant: MERCHANT,
    amount: paymentFixture.amount,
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

/** The merchant's view, settlement included, as the charges service gives it. */
function toReport(charge: StoredCharge): ReportedCharge {
  return {
    reference: charge.reference,
    amount: charge.amount.toString(),
    mint: charge.mint,
    ...(charge.message === null ? {} : { concept: charge.message }),
    status: chargeStatusAt(charge, new Date()),
    createdAt: charge.created_at.toISOString(),
    expiresAt: charge.expires_at.toISOString(),
    link: `solana:http%3A%2F%2Flocalhost%2Fpay%2F${charge.reference}`,
    ...(charge.paid_signature === null
      ? {}
      : { paidSignature: charge.paid_signature }),
    ...(charge.paid_at === null
      ? {}
      : { paidAt: charge.paid_at.toISOString() }),
  };
}

/**
 * The slice `src/app.ts` passes in, over charges in memory. The real one is
 * the charges feature's service; this feature can't import it.
 */
function reportPaymentWith(
  charges: Map<Address, StoredCharge>,
  getTransaction: GetFinalizedTransaction,
): ReportPayment {
  return async (reference, paymentSignature): Promise<ReportPaymentResult> => {
    if (!isAddress(reference)) {
      return { ok: false, error: "charge_not_found" };
    }
    const charge = charges.get(reference);
    if (charge === undefined) {
      return { ok: false, error: "charge_not_found" };
    }
    if (charge.status === "paid") {
      return { ok: true, charge: toReport(charge), outcome: "already_paid" };
    }

    let transaction: Awaited<ReturnType<GetFinalizedTransaction>>;
    try {
      transaction = await getTransaction(paymentSignature);
    } catch (cause) {
      return { ok: false, error: "rpc_unavailable", cause };
    }
    if (transaction === null) {
      return {
        ok: true,
        charge: toReport(charge),
        outcome: "not_the_payment",
        reason: null,
      };
    }

    const validation = validatePayment(
      transaction,
      {
        recipient: charge.merchant,
        amount: charge.amount,
        splToken: charge.mint,
        reference: [charge.reference],
      },
      PAYMENT_TOKEN,
    );
    if (!validation.valid) {
      return {
        ok: true,
        charge: toReport(charge),
        outcome: "not_the_payment",
        reason: validation.reason,
      };
    }

    for (const other of charges.values()) {
      if (
        other.status === "paid" &&
        other.paid_signature === paymentSignature &&
        other.merchant === charge.merchant &&
        other.mint === charge.mint
      ) {
        return { ok: false, error: "payment_pays_another_charge" };
      }
    }

    const paidAt =
      transaction.blockTime === null
        ? new Date()
        : new Date(Number(transaction.blockTime) * 1000);
    const paid: StoredCharge = {
      ...charge,
      status: "paid",
      paid_signature: paymentSignature,
      paid_at: paidAt,
    };
    charges.set(reference, paid);
    return { ok: true, charge: toReport(paid), outcome: "marked_paid" };
  };
}

function makeApp({
  getTransaction = () => Promise.resolve(null),
  buildStoredPayment = () =>
    Promise.resolve({ ok: false, error: "charge_not_found" }),
}: {
  getTransaction?: GetFinalizedTransaction;
  buildStoredPayment?: BuildStoredPayment;
} = {}) {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sessions = createSessionTokens({ key, kind: "wallet" });
  const charges = new Map<Address, StoredCharge>();
  const limiters = createRateLimiters();
  const app = payRoutes({
    buildStoredPayment,
    readCharge: () => Promise.resolve({ ok: false, error: "charge_not_found" }),
    reportPayment: reportPaymentWith(charges, getTransaction),
    sessionAuth: sessionAuth(sessions),
    rateLimit: rateLimit(limiters),
    chargeBudget: createChargeBudget(limiters),
  });
  return { app, key, sessions, charges };
}

type Setup = ReturnType<typeof makeApp>;

function seed(setup: Setup, overrides: Partial<StoredCharge> = {}) {
  const charge = pendingCharge(overrides);
  setup.charges.set(charge.reference, charge);
  return charge;
}

async function report(
  setup: Setup,
  reference: string,
  {
    body = { signature: paymentFixture.signature },
    signer = setup.sessions,
    session = PAYER,
  }: {
    body?: unknown;
    signer?: SessionTokens;
    session?: Address | null;
  } = {},
) {
  const headers = new Headers();
  if (session !== null) {
    headers.set(
      "authorization",
      `Bearer ${(await signer.sign(session)).token}`,
    );
  }
  if (body !== undefined) headers.set("content-type", "application/json");
  const response = await setup.app.handle(
    new Request(`http://localhost/pay/${reference}/payment`, {
      method: "POST",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const responseBody: unknown = await response.json();
  return { status: response.status, body: responseBody };
}

let logs: ReturnType<typeof spyOnRequestLogs>;

beforeEach(() => {
  vi.setSystemTime(NOW);
  logs = spyOnRequestLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function pay(
  setup: Setup,
  reference: string,
  { account = PAYER }: { account?: string } = {},
) {
  const headers = new Headers({
    authorization: `Bearer ${(await setup.sessions.sign(PAYER)).token}`,
    "content-type": "application/json",
  });
  const response = await setup.app.handle(
    new Request(`http://localhost/pay/${reference}`, {
      method: "POST",
      headers,
      body: JSON.stringify({ account }),
    }),
  );
  const responseBody: unknown = await response.json();
  return {
    status: response.status,
    headers: response.headers,
    body: responseBody,
  };
}

describe("POST /pay/:reference", () => {
  it("answers the signed transaction and until when it's valid", async () => {
    const reference = createReference();
    const setup = makeApp({
      buildStoredPayment: () =>
        Promise.resolve({
          ok: true,
          request: {
            recipient: MERCHANT,
            amount: 1_200_000n,
            splToken: PAYMENT_TOKEN.mint,
            reference: [reference],
          },
          transaction: "AAAA",
          lastValidBlockHeight: "123456789",
          feePayer: MERCHANT,
        }),
    });

    expect(await pay(setup, reference)).toMatchObject({
      status: 200,
      body: { transaction: "AAAA", lastValidBlockHeight: "123456789" },
    });
    expect(logs.info).toHaveBeenCalledWith(
      {
        address: PAYER,
        recipient: MERCHANT,
        amount: "1200000",
        reference: [reference],
        feePayer: MERCHANT,
      },
      "Payment sponsored",
    );
  });

  it("answers 409 merchant_not_registered", async () => {
    const setup = makeApp({
      buildStoredPayment: () =>
        Promise.resolve({
          ok: false,
          error: "merchant_not_registered",
          merchant: MERCHANT,
          reason: "missing",
        }),
    });

    expect(await pay(setup, createReference())).toMatchObject({
      status: 409,
      body: { error: "merchant_not_registered" },
    });
    expect(logs.warn).toHaveBeenCalledWith(
      { merchant: MERCHANT, reason: "missing" },
      "The charge's merchant isn't registered",
    );
  });

  it("answers 429 with Retry-After when the sponsor budget is spent", async () => {
    const setup = makeApp({
      buildStoredPayment: () =>
        Promise.resolve({ ok: false, error: "rate_limited", retryAfter: 4 }),
    });

    const response = await pay(setup, createReference());

    expect(response.status).toBe(429);
    expect(response.body).toStrictEqual({ error: "rate_limited" });
    expect(response.headers.get("retry-after")).toBe("4");
    expect(logs.warn).toHaveBeenCalledWith(
      { address: PAYER, limit: "sponsoredPayments", retryAfter: 4 },
      "Rate limited",
    );
  });

  it("answers 503 sponsor_unavailable when the check refuses to sign", async () => {
    const setup = makeApp({
      buildStoredPayment: () =>
        Promise.resolve({
          ok: false,
          error: "sponsor_unavailable",
          reason: "check_failed",
          problem: "wrong_fee_payer",
        }),
    });

    expect(await pay(setup, createReference())).toMatchObject({
      status: 503,
      body: { error: "sponsor_unavailable" },
    });
    expect(logs.error).toHaveBeenCalledWith(
      { address: PAYER, problem: "wrong_fee_payer" },
      "Refused to sign a payment that failed the sponsoring check",
    );
  });

  it("answers 503 sponsor_unavailable when the signer fails", async () => {
    const cause = new Error("KMS down");
    const setup = makeApp({
      buildStoredPayment: () =>
        Promise.resolve({
          ok: false,
          error: "sponsor_unavailable",
          reason: "signing_failed",
          cause,
        }),
    });

    expect(await pay(setup, createReference())).toMatchObject({
      status: 503,
      body: { error: "sponsor_unavailable" },
    });
    expect(logs.error).toHaveBeenCalledWith(
      { address: PAYER, err: cause },
      "The fee payer couldn't sign the payment",
    );
  });

  it.each([
    ["registry", "Couldn't read the merchant registry"],
    ["blockhash", "Couldn't read the latest blockhash"],
  ] as const)(
    "answers 503 rpc_unavailable and says the %s failed",
    async (operation, message) => {
      const cause = new Error("fetch failed");
      const setup = makeApp({
        buildStoredPayment: () =>
          Promise.resolve({
            ok: false,
            error: "rpc_unavailable",
            operation,
            cause,
          }),
      });

      expect(await pay(setup, createReference())).toMatchObject({
        status: 503,
        body: { error: "rpc_unavailable" },
      });
      expect(logs.warn).toHaveBeenCalledWith(
        { address: PAYER, err: cause },
        message,
      );
    },
  );
});

describe("POST /pay/:reference/payment", () => {
  it("marks the charge paid from the reported transaction", async () => {
    const getTransaction = vi.fn<GetFinalizedTransaction>(() =>
      Promise.resolve(paymentFixture.transaction),
    );
    const setup = makeApp({ getTransaction });
    const charge = seed(setup);

    const { status, body } = await report(setup, charge.reference);

    expect(status).toBe(200);
    expect(body).toMatchObject({
      reference: charge.reference,
      status: "paid",
    });
    expect(body).not.toHaveProperty("paidSignature");
    expect(body).not.toHaveProperty("paidAt");
    expect(setup.charges.get(charge.reference)).toMatchObject({
      status: "paid",
      paid_signature: paymentFixture.signature,
    });
    expect(getTransaction).toHaveBeenCalledWith(paymentFixture.signature);
    expect(logs.info).toHaveBeenCalledWith(
      { address: PAYER, reference: charge.reference },
      "Charge paid",
    );
  });

  it("is idempotent: a paid charge answers without reading the transaction again", async () => {
    const getTransaction = vi.fn<GetFinalizedTransaction>(() =>
      Promise.resolve(paymentFixture.transaction),
    );
    const setup = makeApp({ getTransaction });
    const charge = seed(setup);

    await report(setup, charge.reference);
    const { status, body } = await report(setup, charge.reference);

    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "paid" });
    expect(body).not.toHaveProperty("paidSignature");
    expect(body).not.toHaveProperty("paidAt");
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
    const getTransaction = vi.fn<GetFinalizedTransaction>(() =>
      Promise.resolve(transaction),
    );
    const setup = makeApp({ getTransaction });
    const charge = seed(setup);
    const second = seed(setup, { reference: secondReference });

    expect(await report(setup, charge.reference)).toMatchObject({
      status: 200,
      body: { status: "paid" },
    });
    expect(await report(setup, second.reference)).toMatchObject({
      status: 409,
      body: { error: "payment_pays_another_charge" },
    });
    expect(setup.charges.get(second.reference)?.status).toBe("pending");
    expect(logs.info).toHaveBeenCalledWith(
      { address: PAYER, reference: secondReference },
      "Reported payment pays another charge",
    );
  });

  it.each([
    ["an unknown reference", createReference()],
    ["a reference that isn't an address", "not-an-address"],
  ])("answers 404 to %s", async (_, reference) => {
    const { status, body } = await report(makeApp(), reference);

    expect(status).toBe(404);
    expect(body).toStrictEqual({ error: "charge_not_found" });
  });

  it("answers 503 when the transaction can't be read", async () => {
    const cause = new Error("fetch failed");
    const setup = makeApp({
      getTransaction: () => Promise.reject(cause),
    });
    const charge = seed(setup);

    expect(await report(setup, charge.reference)).toMatchObject({
      status: 503,
      body: { error: "rpc_unavailable" },
    });
    expect(logs.warn).toHaveBeenCalledWith(
      { address: PAYER, err: cause },
      "Couldn't read the transaction",
    );
  });

  it.each([
    ["no signature", {}],
    ["a signature that isn't base58", { signature: "not-a-signature" }],
  ])("rejects a body with %s", async (_, body) => {
    const setup = makeApp();
    const charge = seed(setup);

    expect(await report(setup, charge.reference, { body })).toMatchObject({
      status: 400,
      body: { error: "invalid_body" },
    });
  });

  it("needs a wallet session", async () => {
    const setup = makeApp();
    const charge = seed(setup);

    expect(
      await report(setup, charge.reference, { session: null }),
    ).toMatchObject({
      status: 401,
      body: { error: "invalid_session" },
    });
  });

  it("doesn't take a merchant session", async () => {
    const setup = makeApp();
    const charge = seed(setup);
    const signer = createSessionTokens({ key: setup.key, kind: "merchant" });

    expect(
      await report(setup, charge.reference, { signer, session: MERCHANT }),
    ).toMatchObject({
      status: 401,
      body: { error: "invalid_session" },
    });
  });
});
