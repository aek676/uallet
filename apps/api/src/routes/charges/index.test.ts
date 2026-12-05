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

import { createMerchantLookup } from "#/lib/merchant-lookup";
import type { RateLimit } from "#/lib/rate-limit";
import { createSessionTokens, type SessionTokens } from "#/lib/session-token";
import type { FetchAccount } from "#/lib/solana-rpc";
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

/** The feature as `src/app.ts` builds it, with charges in memory. */
function makeApp({ limit }: { limit?: RateLimit } = {}) {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sessions = createSessionTokens({ key, kind: "merchant" });
  const repository = createMemoryChargesRepository();
  const app = chargesRoutes({
    charges: createChargesService({
      charges: repository,
      token: PAYMENT_TOKEN,
      paymentRequestUrl: ENDPOINT,
    }),
    merchantAuth: merchantAuth({
      sessions,
      findMerchant: createMerchantLookup({ fetchAccount }),
    }),
    rateLimit: rateLimit(
      createRateLimiters(limit === undefined ? {} : { charges: limit }),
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
  { concept }: { concept?: string } = {},
) {
  const { status, body } = await create(setup, {
    amount: "1200000",
    ...(concept === undefined ? {} : { concept }),
  });
  if (status !== 200) throw new Error(`Couldn't create a charge: ${status}`);
  return Created.parse(body).reference;
}

const cancel = (setup: Setup, reference: string, options = {}) =>
  call(setup, "POST", `/charges/${reference}/cancel`, options);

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

describe("sessions", () => {
  it("refuses a wallet session, though it's signed with the same key", async () => {
    const setup = makeApp();
    const reference = await createdReference(setup);
    const signer = createSessionTokens({ key: setup.key, kind: "wallet" });
    const results = await Promise.all([
      create(setup, { amount: "1200000" }, { signer }),
      call(setup, "GET", `/charges/${reference}`, { signer }),
      cancel(setup, reference, { signer }),
    ]);
    expect(results.map(({ status, body }) => ({ status, body }))).toEqual(
      Array.from({ length: 3 }, () => ({
        status: 401,
        body: { error: "invalid_session" },
      })),
    );
  });
});
