import {
  address,
  blockhash,
  getBase64Encoder,
  getTransactionDecoder,
} from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import { buildPaymentTransaction } from "@repo/payments/transfer";

import type { Db } from "#/lib/db/index";
import { migrateToLatest } from "#/lib/db/migrations";
import { createSessionTokens, type SessionTokens } from "#/lib/session-token";
import type { GetLatestBlockhash } from "#/lib/solana-rpc";
import {
  createChargeBudget,
  createRateLimiters,
  rateLimit,
} from "#/plugins/rate-limit";
import { sessionAuth } from "#/plugins/session-auth";
import type { NewCharge } from "#/routes/charges/repository";
import { createChargesRepository } from "#/routes/charges/repository";
import { payRoutes } from "#/routes/pay/index";
import {
  createChargeReader,
  createPaymentBuilder,
  createStoredPaymentBuilder,
} from "#/routes/pay/service";
import { createTestDatabase } from "#test/database";

const PAYER = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const NOW = new Date("2026-12-02T12:00:00.000Z");
const LIFETIME = {
  blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
  lastValidBlockHeight: 123_456_789n,
};

const getLatestBlockhash: GetLatestBlockhash = () => Promise.resolve(LIFETIME);

function newCharge(overrides: Partial<NewCharge> = {}): NewCharge {
  return {
    reference: createReference(),
    merchant: MERCHANT,
    amount: 1_200_000n,
    mint: PAYMENT_TOKEN.mint,
    message: "Café con leche",
    created_at: NOW,
    expires_at: new Date(NOW.getTime() + 15 * 60_000),
    ...overrides,
  };
}

const databases: Db[] = [];

async function migratedDatabase(): Promise<Db> {
  const db = await createTestDatabase();
  databases.push(db);
  const { error } = await migrateToLatest(db);
  if (error !== undefined) {
    throw new Error("Couldn't migrate the test database", { cause: error });
  }
  return db;
}

let repository: ReturnType<typeof createChargesRepository>;
let app: ReturnType<typeof payRoutes>;
let sessions: SessionTokens<"wallet">;

beforeEach(async () => {
  vi.setSystemTime(NOW);
  const db = await migratedDatabase();
  repository = createChargesRepository(db);
  const charges = repository;
  sessions = createSessionTokens({
    key: crypto.getRandomValues(new Uint8Array(32)),
    kind: "wallet",
  });
  const limiters = createRateLimiters();
  app = payRoutes({
    buildPayment: createPaymentBuilder({
      getLatestBlockhash,
      token: PAYMENT_TOKEN,
    }),
    buildStoredPayment: createStoredPaymentBuilder({
      charges,
      getLatestBlockhash,
      token: PAYMENT_TOKEN,
    }),
    readCharge: createChargeReader({
      charges,
      findMerchant: () =>
        Promise.resolve({
          ok: false,
          error: "not_a_merchant",
          reason: "missing",
        }),
    }),
    sessionAuth: sessionAuth(sessions),
    rateLimit: rateLimit(limiters),
    chargeBudget: createChargeBudget(limiters),
  });
});

afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(databases.splice(0).map((db) => db.destroy()));
});

async function payCharge(reference: string) {
  const { token } = await sessions.sign(PAYER);
  const response = await app.handle(
    new Request(`http://localhost/pay/${reference}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ account: PAYER }),
    }),
  );
  const body: unknown = await response.json();
  return { status: response.status, body };
}

describe("paying a stored charge against Postgres", () => {
  it("pays a pending charge with the transaction built from its row", async () => {
    const charge = newCharge();
    await repository.insert(charge);

    const { status, body } = await payCharge(charge.reference);

    expect(status).toBe(200);
    const { transaction } = z
      .strictObject({ transaction: z.string() })
      .parse(body);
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
      payer: PAYER,
      token: PAYMENT_TOKEN,
      lifetime: LIFETIME,
    });
    expect(decoded.messageBytes).toEqual(expected.messageBytes);
    expect(decoded.signatures).toEqual({ [PAYER]: null });
  });

  it("answers 409 to a cancelled charge", async () => {
    const charge = newCharge();
    await repository.insert(charge);
    await repository.cancel(charge.reference, MERCHANT, NOW);

    expect(await payCharge(charge.reference)).toMatchObject({
      status: 409,
      body: { error: "charge_not_payable", status: "cancelled" },
    });
  });

  it("answers 409 to an expired charge", async () => {
    const charge = newCharge({
      created_at: new Date(NOW.getTime() - 20 * 60_000),
      expires_at: new Date(NOW.getTime() - 5 * 60_000),
    });
    await repository.insert(charge);

    expect(await payCharge(charge.reference)).toMatchObject({
      status: 409,
      body: { error: "charge_not_payable", status: "expired" },
    });
  });
});
