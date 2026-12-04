import { address, createSolanaRpc, getBase64Decoder } from "@solana/kit";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApiSessions } from "@repo/api-client/session";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { getMerchantAttestationAddress } from "@repo/payments/merchant-registry";
import { createReference } from "@repo/payments/reference";
import {
  type ExistingAccount,
  merchantAttestationAccount,
} from "@repo/payments/testing/merchant-attestation";

import {
  type ChargeLoadResult,
  loadCharge,
} from "#/features/pay/utils/load-charge";
import type { PaymentLink } from "#/features/pay/utils/payable-charge";

const API_URL = "https://api.test";
const RPC_URL = "https://rpc.test";
const PAYER = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const REFERENCE = createReference();
const ATTESTATION = await getMerchantAttestationAddress(MERCHANT);

const registered = merchantAttestationAccount({
  merchant: MERCHANT,
  address: ATTESTATION,
});

const shortLink: PaymentLink = { kind: "charge-link", reference: REFERENCE };

const longLink: PaymentLink = {
  kind: "transaction-request",
  request: {
    recipient: MERCHANT,
    amount: 1_200_000n,
    splToken: PAYMENT_TOKEN.mint,
    reference: [REFERENCE],
    label: "The link's label",
    message: "Café con leche",
  },
};

const CHARGE = {
  reference: REFERENCE,
  recipient: MERCHANT,
  amount: "1200000",
  splToken: PAYMENT_TOKEN.mint,
  label: "Another label",
  message: "Café con leche",
  status: "pending",
  expiresAt: "2026-12-04T20:00:00.000Z",
};

function pending(overrides: Record<string, unknown> = {}) {
  return { ...CHARGE, ...overrides };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const SESSION = () =>
  json({
    token: "session-token",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  });

/** An account as the RPC returns it over JSON. */
function rpcAccount(account: ExistingAccount) {
  return {
    data: [getBase64Decoder().decode(account.data), "base64"],
    executable: account.executable,
    lamports: Number(account.lamports),
    owner: account.programAddress,
    rentEpoch: 0,
    space: Number(account.space),
  };
}

type RpcCall = { method: string; params: unknown[] };

function setup({
  charge = () => json(pending()),
  apiFailure,
  rpcAccount: account = registered,
  rpcFailure,
}: {
  charge?: () => Response;
  apiFailure?: Error;
  rpcAccount?: ExistingAccount | null;
  rpcFailure?: Error;
} = {}) {
  const apiRequests: Request[] = [];
  const rpcCalls: RpcCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      if (new URL(request.url).origin === RPC_URL) {
        const body: unknown = await request.json();
        if (
          typeof body !== "object" ||
          body === null ||
          !("id" in body) ||
          (typeof body.id !== "number" && typeof body.id !== "string") ||
          !("method" in body) ||
          typeof body.method !== "string" ||
          !("params" in body) ||
          !Array.isArray(body.params)
        ) {
          throw new TypeError("Unexpected RPC request");
        }
        rpcCalls.push({ method: body.method, params: body.params });
        if (rpcFailure) throw rpcFailure;
        return json({
          jsonrpc: "2.0",
          id: body.id,
          result: {
            context: { slot: 1 },
            value: account === null ? null : rpcAccount(account),
          },
        });
      }

      apiRequests.push(request);
      if (apiFailure) throw apiFailure;
      if (new URL(request.url).pathname === "/auth/session") return SESSION();
      return charge();
    }),
  );
  const { apiClient } = createApiSessions({ baseUrl: API_URL, kind: "wallet" });
  const api = apiClient({
    address: PAYER,
    identity: { getIdToken: () => Promise.resolve("id-token") },
  });
  const rpc = createSolanaRpc(RPC_URL);
  return { api, rpc, apiRequests, rpcCalls };
}

function chargeOf(result: ChargeLoadResult) {
  if (!result.ok)
    throw new Error(`Expected a charge: ${JSON.stringify(result)}`);
  return result.charge;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadCharge", () => {
  it("reads a long link from its query, without calling the API", async () => {
    const { api, rpc, apiRequests } = setup();

    const result = await loadCharge(longLink, { api, rpc, payer: PAYER });

    expect(chargeOf(result).request).toEqual({
      recipient: MERCHANT,
      amount: 1_200_000n,
      splToken: PAYMENT_TOKEN.mint,
      reference: [REFERENCE],
      message: "Café con leche",
    });
    expect(chargeOf(result).request).not.toHaveProperty("label");
    expect(chargeOf(result).merchant).toEqual({
      address: MERCHANT,
      name: "Cafetería Central",
    });
    expect(chargeOf(result).link).toBe(longLink);
    expect(apiRequests).toEqual([]);
  });

  it("reads a short link from the API and never shows its label", async () => {
    const { api, rpc, apiRequests } = setup();

    const result = await loadCharge(shortLink, { api, rpc, payer: PAYER });

    expect(
      apiRequests.map(
        (request) => `${request.method} ${new URL(request.url).pathname}`,
      ),
    ).toEqual(["POST /auth/session", `GET /pay/${REFERENCE}`]);
    expect(apiRequests[1]?.headers.get("authorization")).toBe(
      "Bearer session-token",
    );
    const charge = chargeOf(result);
    expect(charge.request).toEqual({
      recipient: MERCHANT,
      amount: 1_200_000n,
      splToken: PAYMENT_TOKEN.mint,
      reference: [REFERENCE],
      message: "Café con leche",
    });
    expect(charge.request).not.toHaveProperty("label");
    expect(charge.merchant.name).toBe("Cafetería Central");
    expect(charge.link).toBe(shortLink);
  });

  it("asks the RPC for the attestation at confirmed", async () => {
    const { api, rpc, rpcCalls } = setup();

    await loadCharge(longLink, { api, rpc, payer: PAYER });

    expect(rpcCalls).toEqual([
      {
        method: "getAccountInfo",
        params: [ATTESTATION, { commitment: "confirmed", encoding: "base64" }],
      },
    ]);
  });

  it.each(["paid", "cancelled", "expired"] as const)(
    "rejects a %s charge without reading the registry",
    async (status) => {
      const { api, rpc, rpcCalls } = setup({
        charge: () => json(pending({ status })),
      });

      await expect(
        loadCharge(shortLink, { api, rpc, payer: PAYER }),
      ).resolves.toEqual({ ok: false, retryable: false, problem: status });
      expect(rpcCalls).toEqual([]);
    },
  );

  it("is not-found when the API has no charge", async () => {
    const { api, rpc } = setup({
      charge: () => json({ error: "charge_not_found" }, 404),
    });

    await expect(
      loadCharge(shortLink, { api, rpc, payer: PAYER }),
    ).resolves.toEqual({ ok: false, retryable: false, problem: "not-found" });
  });

  it.each([
    ["is unreachable", { apiFailure: new TypeError("Failed to fetch") }],
    [
      "answers 502",
      { charge: () => new Response("Bad Gateway", { status: 502 }) },
    ],
    ["answers 429", { charge: () => json({ error: "rate_limited" }, 429) }],
    ["answers 401", { charge: () => json({ error: "invalid_session" }, 401) }],
  ] satisfies [string, Parameters<typeof setup>[0]][])(
    "is api-unavailable when the API %s",
    async (_, options) => {
      const { api, rpc } = setup(options);

      await expect(
        loadCharge(shortLink, { api, rpc, payer: PAYER }),
      ).resolves.toEqual({
        ok: false,
        retryable: true,
        problem: "api-unavailable",
      });
    },
  );

  it("is registry-unavailable when the RPC fails", async () => {
    const { api, rpc } = setup({ rpcFailure: new Error("fetch failed") });

    await expect(
      loadCharge(longLink, { api, rpc, payer: PAYER }),
    ).resolves.toEqual({
      ok: false,
      retryable: true,
      problem: "registry-unavailable",
    });
  });

  it.each([
    ["the recipient isn't an address", { recipient: "not-an-address" }],
    ["the amount is zero", { amount: "0" }],
    ["the amount has decimals", { amount: "12.5" }],
    ["the reference isn't the link's", { reference: createReference() }],
  ] as const)("is invalid when %s", async (_, overrides) => {
    const { api, rpc } = setup({
      charge: () => json(pending(overrides)),
    });

    await expect(
      loadCharge(shortLink, { api, rpc, payer: PAYER }),
    ).resolves.toEqual({ ok: false, retryable: false, problem: "invalid" });
  });

  it("rejects another token", async () => {
    const { api, rpc } = setup({
      charge: () => json(pending({ splToken: createReference() })),
    });

    await expect(
      loadCharge(shortLink, { api, rpc, payer: PAYER }),
    ).resolves.toEqual({ ok: false, retryable: false, problem: "wrong-token" });
  });

  it("rejects paying yourself", async () => {
    const { api, rpc } = setup({
      charge: () => json(pending({ recipient: PAYER })),
    });

    await expect(
      loadCharge(shortLink, { api, rpc, payer: PAYER }),
    ).resolves.toEqual({
      ok: false,
      retryable: false,
      problem: "self-payment",
    });
  });

  it("rejects a merchant without an attestation", async () => {
    const { api, rpc } = setup({ rpcAccount: null });

    await expect(
      loadCharge(longLink, { api, rpc, payer: PAYER }),
    ).resolves.toEqual({
      ok: false,
      retryable: false,
      problem: "merchant-not-registered",
    });
  });
});
