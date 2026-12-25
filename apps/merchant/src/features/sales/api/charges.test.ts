import { address } from "@solana/kit";
import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApiSessions } from "@repo/api-client/session";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";

import {
  getCharges,
  getChargesQueryOptions,
} from "#/features/sales/api/get-charges";
import { getChargesTotals } from "#/features/sales/api/get-charges-totals";

const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const REFERENCE = createReference();
const FROM = new Date("2026-12-23T23:00:00.000Z");

const RECORD = {
  reference: REFERENCE,
  amount: "1200000",
  mint: PAYMENT_TOKEN.mint,
  status: "pending",
  createdAt: "2026-12-24T12:00:00.000Z",
  expiresAt: "2026-12-24T12:15:00.000Z",
  link: `solana:https%3A%2F%2Fapi.test%2Fpay%2F${REFERENCE}`,
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** The merchant client with a stubbed fetch; `answer` answers its routes. */
function setup(answer: () => Response) {
  const seen: URL[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(new Request(input, init).url);
      if (url.pathname === "/auth/merchant-session") {
        return Promise.resolve(
          json({
            token: "session-token",
            expiresAt: new Date(Date.now() + 12 * 3_600_000).toISOString(),
          }),
        );
      }
      seen.push(url);
      return Promise.resolve(answer());
    }),
  );
  const { apiClient } = createApiSessions({
    baseUrl: "https://api.test",
    kind: "merchant",
  });
  const api = apiClient({
    address: MERCHANT,
    identity: { getIdToken: () => Promise.resolve("id-token") },
  });
  return { api, seen };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("getCharges", () => {
  it("reads a page of the charges since `from`", async () => {
    const page = { charges: [RECORD], next: REFERENCE };
    const { api, seen } = setup(() => json(page));

    await expect(getCharges({ api, from: FROM })).resolves.toEqual(page);
    expect(seen[0]?.pathname).toBe("/charges");
    expect(Object.fromEntries(seen[0]?.searchParams ?? [])).toEqual({
      from: FROM.toISOString(),
    });
  });

  it("asks for one status, after a charge", async () => {
    const { api, seen } = setup(() => json({ charges: [] }));

    await getCharges({ api, from: FROM, status: "paid", before: REFERENCE });

    expect(Object.fromEntries(seen[0]?.searchParams ?? [])).toEqual({
      from: FROM.toISOString(),
      status: "paid",
      before: REFERENCE,
    });
  });

  it.each([
    ["the API answers 503", () => json({ error: "rpc_unavailable" }, 503)],
    ["the answer isn't a page", () => json({ charges: [{}] })],
  ])("rejects when %s", async (_, answer) => {
    const { api } = setup(answer);

    await expect(getCharges({ api, from: FROM })).rejects.toBeInstanceOf(Error);
  });
});

describe("getChargesQueryOptions", () => {
  it("pages on from the first page's day past midnight, until read again", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 24, 23, 59) });
    const { api, seen } = setup(() =>
      json({ charges: [RECORD], next: REFERENCE }),
    );
    const charges = new InfiniteQueryObserver(
      new QueryClient(),
      getChargesQueryOptions(api, MERCHANT, "today", undefined),
    );
    const asked = () =>
      seen.splice(0).map((url) => Object.fromEntries(url.searchParams));
    const yesterday = new Date(2026, 11, 24).toISOString();
    const today = new Date(2026, 11, 25).toISOString();

    await charges.refetch();
    vi.setSystemTime(new Date(2026, 11, 25, 0, 1));
    await charges.fetchNextPage();
    expect(asked()).toEqual([
      { from: yesterday },
      { from: yesterday, before: REFERENCE },
    ]);

    await charges.refetch();
    expect(asked()).toEqual([
      { from: today },
      { from: today, before: REFERENCE },
    ]);
  });
});

describe("getChargesTotals", () => {
  it("reads the totals since `from`", async () => {
    const totals = { received: "9007199254740993", payments: 2 };
    const { api, seen } = setup(() => json(totals));

    await expect(getChargesTotals({ api, from: FROM })).resolves.toEqual(
      totals,
    );
    expect(seen[0]?.pathname).toBe("/charges/totals");
    expect(seen[0]?.searchParams.get("from")).toBe(FROM.toISOString());
  });

  it.each([
    ["the API answers 503", () => json({ error: "rpc_unavailable" }, 503)],
    ["the sum isn't base units", () => json({ received: "1.5", payments: 1 })],
  ])("rejects when %s", async (_, answer) => {
    const { api } = setup(answer);

    await expect(getChargesTotals({ api, from: FROM })).rejects.toBeInstanceOf(
      Error,
    );
  });
});
