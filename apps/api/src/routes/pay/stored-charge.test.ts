import {
  type Address,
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

import { RATE_LIMITS, type RateLimitName } from "#/config/rate-limits";
import type { FindMerchant } from "#/lib/merchant-lookup";
import type { RateLimit } from "#/lib/rate-limit";
import { createSessionTokens, type SessionTokens } from "#/lib/session-token";
import type { GetLatestBlockhash } from "#/lib/solana-rpc";
import { inOrder, repeat } from "#/lib/testing/in-order";
import { spyOnRequestLogs } from "#/lib/testing/log-spy";
import {
  createChargeBudget,
  createRateLimiters,
  rateLimit,
} from "#/plugins/rate-limit";
import { sessionAuth } from "#/plugins/session-auth";
import { payRoutes } from "#/routes/pay/index";
import {
  createChargeReader,
  createPaymentBuilder,
  createStoredPaymentBuilder,
} from "#/routes/pay/service";
import {
  createMemoryCharges,
  type MemoryCharges,
  type StoredCharge,
} from "#/routes/pay/testing/memory-charges";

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

let logs: ReturnType<typeof spyOnRequestLogs>;

beforeEach(() => {
  vi.setSystemTime(NOW);
  logs = spyOnRequestLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function stored(overrides: Partial<StoredCharge> = {}): StoredCharge {
  return {
    reference: createReference(),
    merchant: MERCHANT,
    amount: 1_200_000n,
    mint: PAYMENT_TOKEN.mint,
    message: "Café con leche",
    status: "pending",
    created_at: NOW,
    expires_at: new Date(NOW.getTime() + FIFTEEN_MINUTES),
    paid_signature: null,
    paid_at: null,
    ...overrides,
  };
}

type MakeAppOptions = {
  charges?: MemoryCharges;
  getLatestBlockhash?: GetLatestBlockhash;
  findMerchant?: FindMerchant;
  limits?: Partial<Record<RateLimitName, RateLimit>>;
};

const allMerchantsRegistered: FindMerchant = () =>
  Promise.resolve({ ok: true, merchant: { address: MERCHANT, name: NAME } });

/** The feature as `src/app.ts` builds it, with charges in memory. */
function makeApp({
  charges = createMemoryCharges(),
  getLatestBlockhash = () => Promise.resolve(LIFETIME),
  findMerchant = allMerchantsRegistered,
  limits,
}: MakeAppOptions = {}) {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sessions = createSessionTokens({ key, kind: "wallet" });
  const limiters = createRateLimiters(limits ?? {});
  const app = payRoutes({
    buildPayment: createPaymentBuilder({
      getLatestBlockhash,
      token: PAYMENT_TOKEN,
    }),
    buildStoredPayment: createStoredPaymentBuilder({
      charges,
      getLatestBlockhash,
      token: PAYMENT_TOKEN,
    }),
    readCharge: createChargeReader({ charges, findMerchant }),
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

const Transaction = z.strictObject({ transaction: z.string() });

describe("GET /pay/:reference", () => {
  it("serves the stored charge and the merchant's attested name", async () => {
    const charge = stored();
    const setup = makeApp({ charges: createMemoryCharges([charge]) });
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
    const charge = stored({ message: null });
    const setup = makeApp({ charges: createMemoryCharges([charge]) });
    const { body } = await get(setup, charge.reference);

    expect(body).not.toHaveProperty("message");
  });

  it("serves the charge without a label if the merchant isn't registered", async () => {
    const charge = stored();
    const setup = makeApp({
      charges: createMemoryCharges([charge]),
      findMerchant: () =>
        Promise.resolve({
          ok: false,
          error: "not_a_merchant",
          reason: "missing",
        }),
    });
    const { status, body } = await get(setup, charge.reference);

    expect(status).toBe(200);
    expect(body).not.toHaveProperty("label");
    expect(logs.warn).toHaveBeenCalledWith(
      { merchant: MERCHANT, reason: "missing" },
      "The charge's merchant isn't registered",
    );
  });

  it("serves the charge without a label if the registry's RPC fails", async () => {
    const charge = stored();
    const cause = new Error("fetch failed");
    const setup = makeApp({
      charges: createMemoryCharges([charge]),
      findMerchant: () =>
        Promise.resolve({ ok: false, error: "rpc_unavailable", cause }),
    });
    const { status, body } = await get(setup, charge.reference);

    expect(status).toBe(200);
    expect(body).not.toHaveProperty("label");
    expect(logs.warn).toHaveBeenCalledWith(
      { merchant: MERCHANT, err: cause },
      "Couldn't read the merchant registry",
    );
  });

  it("shows a pending charge as expired after its TTL", async () => {
    const charge = stored();
    const setup = makeApp({ charges: createMemoryCharges([charge]) });
    vi.setSystemTime(charge.expires_at);

    expect(await get(setup, charge.reference)).toMatchObject({
      body: { status: "expired" },
    });
  });

  it.each(["paid", "cancelled"] as const)(
    "serves a %s charge with its stored status",
    async (status) => {
      const charge = stored({ status });
      const setup = makeApp({ charges: createMemoryCharges([charge]) });
      expect(await get(setup, charge.reference)).toMatchObject({
        body: { status },
      });
    },
  );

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
    const charge = stored();
    const setup = makeApp({ charges: createMemoryCharges([charge]) });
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
    const charge = stored();
    const setup = makeApp({ charges: createMemoryCharges([charge]) });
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
      payer: PAYER,
      token: PAYMENT_TOKEN,
      lifetime: LIFETIME,
    });
    expect(decoded.messageBytes).toEqual(expected.messageBytes);
    expect(decoded.signatures).toEqual({ [PAYER]: null });
    expect(logs.info).toHaveBeenCalledWith(
      {
        address: PAYER,
        recipient: MERCHANT,
        amount: "1200000",
        reference: [charge.reference],
      },
      "Payment transaction built",
    );
  });

  it("can be retried while the charge stays pending, with the same transaction", async () => {
    const charge = stored();
    const setup = makeApp({ charges: createMemoryCharges([charge]) });

    const first = await pay(setup, charge.reference);
    const second = await pay(setup, charge.reference);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(Transaction.parse(second.body).transaction).toBe(
      Transaction.parse(first.body).transaction,
    );
  });

  it("answers 503 if the blockhash fails, and the next try works", async () => {
    const charge = stored();
    const cause = new Error("fetch failed");
    let calls = 0;
    const getLatestBlockhash: GetLatestBlockhash = () => {
      calls += 1;
      return calls === 1 ? Promise.reject(cause) : Promise.resolve(LIFETIME);
    };
    const setup = makeApp({
      charges: createMemoryCharges([charge]),
      getLatestBlockhash,
    });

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

  it.each(["paid", "cancelled"] as const)(
    "refuses a %s charge, before reading the blockhash",
    async (status) => {
      const charge = stored({ status });
      const getLatestBlockhash = vi.fn<GetLatestBlockhash>(() =>
        Promise.resolve(LIFETIME),
      );
      const setup = makeApp({
        charges: createMemoryCharges([charge]),
        getLatestBlockhash,
      });

      expect(await pay(setup, charge.reference)).toMatchObject({
        status: 409,
        body: { error: "charge_not_payable", status },
      });
      expect(getLatestBlockhash).not.toHaveBeenCalled();
      expect(logs.info).toHaveBeenCalledWith(
        { address: PAYER, reference: charge.reference, status },
        "Charge not payable",
      );
    },
  );

  it("refuses an expired charge, before reading the blockhash", async () => {
    const charge = stored();
    const getLatestBlockhash = vi.fn<GetLatestBlockhash>(() =>
      Promise.resolve(LIFETIME),
    );
    const setup = makeApp({
      charges: createMemoryCharges([charge]),
      getLatestBlockhash,
    });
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
    const charge = stored();
    const setup = makeApp({ charges: createMemoryCharges([charge]) });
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
    const charge = stored({ merchant: PAYER });
    const setup = makeApp({ charges: createMemoryCharges([charge]) });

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
    const charge = stored({ mint: createReference() });
    const setup = makeApp({ charges: createMemoryCharges([charge]) });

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
    const charge = stored();
    const getLatestBlockhash = vi.fn<GetLatestBlockhash>(() =>
      Promise.resolve(LIFETIME),
    );
    const setup = makeApp({
      charges: createMemoryCharges([charge]),
      getLatestBlockhash,
    });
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
    const charge = stored();
    const setup = makeApp({
      charges: createMemoryCharges([charge]),
      limits: {
        payCharge: { burst: 100, refillMs: 60_000 },
        buildsPerCharge: { burst: 1, refillMs: 30_000 },
      },
    });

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
    const charge = stored();
    const setup = makeApp({
      charges: createMemoryCharges([charge]),
      limits: {
        payCharge: { burst: 100, refillMs: 60_000 },
        buildsPerCharge: { burst: 1, refillMs: 30_000 },
      },
    });

    expect(
      await pay(setup, charge.reference, { account: OTHER_PAYER }),
    ).toMatchObject({
      status: 403,
      body: { error: "account_mismatch" },
    });
    expect((await pay(setup, charge.reference)).status).toBe(200);
  });
});
