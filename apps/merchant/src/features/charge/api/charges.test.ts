import { address, getBase58Decoder, signature } from "@solana/kit";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ApiClient } from "@repo/api-client/client";
import { isApiError } from "@repo/api-client/errors";
import { createApiSessions } from "@repo/api-client/session";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import { encodeChargeLink } from "@repo/payments/solana-pay";

import { type StoredCharge } from "#/api/charge-schemas";
import {
  cancelCharge,
  notCancellableStatusOf,
} from "#/features/charge/api/cancel-charge";
import { createCharge } from "#/features/charge/api/create-charge";
import { getCharge } from "#/features/charge/api/get-charge";
import {
  paysAnotherCharge,
  reportChargePayment,
} from "#/features/charge/api/report-charge-payment";
import { toScreenCharge } from "#/features/charge/utils/charge";

const BASE_URL = "https://api.test";
const ENDPOINT = `${BASE_URL}/pay`;
const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const REFERENCE = createReference();
const PAID_SIGNATURE = signature(
  getBase58Decoder().decode(new Uint8Array(64).fill(7)),
);

const RECORD = {
  reference: REFERENCE,
  amount: "1200000",
  mint: PAYMENT_TOKEN.mint,
  concept: "Café con leche",
  status: "pending",
  createdAt: "2026-12-04T12:00:00.000Z",
  expiresAt: "2026-12-04T12:15:00.000Z",
  link: encodeChargeLink(ENDPOINT, REFERENCE),
} satisfies StoredCharge;

type Seen = {
  method: string;
  path: string;
  body: unknown;
  authorization: string | null;
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const SESSION = json({
  token: "session-token",
  expiresAt: new Date(Date.now() + 12 * 3_600_000).toISOString(),
});

/** The merchant client with a stubbed fetch; `handle` answers its routes. */
function setup(handle: (request: Request) => Response | Promise<Response>) {
  const seen: Seen[] = [];
  // Kept so they aren't garbage collected: a lost `Request` never aborts.
  const requests: Request[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      requests.push(request);
      const { pathname } = new URL(request.url);
      let body: unknown = null;
      if (
        request.method !== "GET" &&
        request.headers.get("content-type")?.includes("application/json")
      ) {
        body = await request.clone().json();
      }
      seen.push({
        method: request.method,
        path: pathname,
        body,
        authorization: request.headers.get("authorization"),
      });
      if (pathname === "/auth/merchant-session") return SESSION.clone();
      return handle(request);
    }),
  );
  const { apiClient } = createApiSessions({
    baseUrl: BASE_URL,
    kind: "merchant",
  });
  const api = apiClient({
    address: MERCHANT,
    identity: { getIdToken: () => Promise.resolve("id-token") },
  });
  return { api, seen };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** What `promise` rejected with; fails when it resolves. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error("Expected a rejection");
    },
    (reason: unknown) => reason,
  );
}

const FAILURES = [
  ["the API is unreachable", () => Promise.reject(new TypeError("offline"))],
  ["the API answers 429", () => json({ error: "rate_limited" }, 429)],
  ["the API answers 503", () => json({ error: "rpc_unavailable" }, 503)],
] as const;

const created = () =>
  json({
    reference: REFERENCE,
    link: RECORD.link,
    expiresAt: RECORD.expiresAt,
  });

function report(api: ApiClient) {
  return reportChargePayment({
    api,
    reference: REFERENCE,
    signature: PAID_SIGNATURE,
  });
}

describe("createCharge", () => {
  it("posts the amount and concept with the merchant session", async () => {
    const { api, seen } = setup(created);

    await expect(
      createCharge({ api, amount: 1_200_000n, concept: "Café con leche" }),
    ).resolves.toEqual({
      reference: REFERENCE,
      link: RECORD.link,
      expiresAt: RECORD.expiresAt,
    });
    expect(seen.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /auth/merchant-session",
      "POST /charges",
    ]);
    expect(seen[1]).toMatchObject({
      authorization: "Bearer session-token",
      body: { amount: "1200000", concept: "Café con leche" },
    });
  });

  it("omits the concept when it has none", async () => {
    const { api, seen } = setup(created);

    await createCharge({ api, amount: 1_200_000n });

    expect(seen[1]?.body).toEqual({ amount: "1200000" });
  });

  it.each(["invalid_amount", "invalid_concept"] as const)(
    "rejects with the API's %s",
    async (code) => {
      const { api } = setup(() => json({ error: code }, 400));

      await expect(createCharge({ api, amount: 1n })).rejects.toMatchObject({
        status: 400,
        code,
      });
    },
  );

  it.each([
    ...FAILURES,
    ["the answer isn't a charge", () => json({ reference: "abc" })],
  ] as const)("rejects when %s", async (_, answer) => {
    const { api } = setup(answer);

    await expect(createCharge({ api, amount: 1n })).rejects.toBeInstanceOf(
      Error,
    );
  });
});

describe("getCharge", () => {
  it("reads a pending charge", async () => {
    const { api, seen } = setup(() => json(RECORD));

    await expect(getCharge({ api, reference: REFERENCE })).resolves.toEqual(
      RECORD,
    );
    expect(seen.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /auth/merchant-session",
      `GET /charges/${REFERENCE}`,
    ]);
    expect(seen[1]?.authorization).toBe("Bearer session-token");
  });

  it.each(["expired", "cancelled"] as const)(
    "reads a %s charge",
    async (status) => {
      const { api } = setup(() => json({ ...RECORD, status }));

      await expect(
        getCharge({ api, reference: REFERENCE }),
      ).resolves.toMatchObject({ status });
    },
  );

  it("reads a paid charge's signature and time", async () => {
    const paid = {
      ...RECORD,
      status: "paid",
      paidSignature: PAID_SIGNATURE,
      paidAt: "2026-12-04T12:05:00.000Z",
    };
    const { api } = setup(() => json(paid));

    await expect(getCharge({ api, reference: REFERENCE })).resolves.toEqual(
      paid,
    );
  });

  it("rejects with a 404 when the API doesn't know the charge", async () => {
    const { api } = setup(() => json({ error: "charge_not_found" }, 404));

    const error = await rejection(getCharge({ api, reference: REFERENCE }));

    expect(isApiError(error) && error.status).toBe(404);
  });

  it.each([
    ...FAILURES,
    ["the amount isn't base units", () => json({ ...RECORD, amount: "12.5" })],
    [
      "the reference isn't an address",
      () => json({ ...RECORD, reference: "x" }),
    ],
    ["the status is unknown", () => json({ ...RECORD, status: "lost" })],
    ["the link is missing", () => json({ ...RECORD, link: undefined })],
  ] as const)("rejects when %s", async (_, answer) => {
    const { api } = setup(answer);

    await expect(
      getCharge({ api, reference: REFERENCE }),
    ).rejects.toBeInstanceOf(Error);
  });
});

describe("cancelCharge", () => {
  it("cancels the charge", async () => {
    const { api, seen } = setup(() => json({ ...RECORD, status: "cancelled" }));

    await expect(
      cancelCharge({ api, reference: REFERENCE }),
    ).resolves.toMatchObject({ status: "cancelled" });
    expect(seen.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /auth/merchant-session",
      `POST /charges/${REFERENCE}/cancel`,
    ]);
  });

  it.each(["paid", "cancelled", "expired"] as const)(
    "says why a %s charge can't be cancelled",
    async (status) => {
      const { api } = setup(() =>
        json({ error: "charge_not_cancellable", status }, 409),
      );

      const error = await rejection(
        cancelCharge({ api, reference: REFERENCE }),
      );

      expect(notCancellableStatusOf(error)).toBe(status);
    },
  );

  it("rejects with a 404 when the API doesn't know the charge", async () => {
    const { api } = setup(() => json({ error: "charge_not_found" }, 404));

    const error = await rejection(cancelCharge({ api, reference: REFERENCE }));

    expect(isApiError(error) && error.status).toBe(404);
    expect(notCancellableStatusOf(error)).toBeUndefined();
  });

  it.each([
    ...FAILURES,
    ["the 409 isn't a refusal", () => json({ error: "other" }, 409)],
  ] as const)("is no refusal when %s", async (_, answer) => {
    const { api } = setup(answer);

    const error = await rejection(cancelCharge({ api, reference: REFERENCE }));

    expect(notCancellableStatusOf(error)).toBeUndefined();
  });
});

describe("reportChargePayment", () => {
  it("posts the signature with the merchant session and reads the record", async () => {
    const paid = {
      ...RECORD,
      status: "paid",
      paidSignature: PAID_SIGNATURE,
      paidAt: "2026-12-04T12:05:00.000Z",
    };
    const { api, seen } = setup(() => json(paid));

    await expect(report(api)).resolves.toEqual(paid);
    expect(seen.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /auth/merchant-session",
      `POST /charges/${REFERENCE}/payment`,
    ]);
    expect(seen[1]).toMatchObject({
      authorization: "Bearer session-token",
      body: { signature: PAID_SIGNATURE },
    });
  });

  it("rejects with a 404 when the API doesn't know the charge", async () => {
    const { api } = setup(() => json({ error: "charge_not_found" }, 404));

    const error = await rejection(report(api));

    expect(isApiError(error) && error.status).toBe(404);
    expect(paysAnotherCharge(error)).toBe(false);
  });

  it("says when the transaction already paid another charge", async () => {
    const { api } = setup(() =>
      json({ error: "payment_pays_another_charge" }, 409),
    );

    expect(paysAnotherCharge(await rejection(report(api)))).toBe(true);
  });

  it("is no refusal when a 409 isn't that one", async () => {
    const { api } = setup(() => json({ error: "other" }, 409));

    expect(paysAnotherCharge(await rejection(report(api)))).toBe(false);
  });

  it("passes its signal to the request: an abort rejects", async () => {
    const { api, seen } = setup(
      ({ signal }) =>
        new Promise<Response>((_, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    const controller = new AbortController();

    const reported = reportChargePayment({
      api,
      reference: REFERENCE,
      signature: PAID_SIGNATURE,
      signal: controller.signal,
    });
    await vi.waitFor(() => {
      expect(seen).toHaveLength(2);
    });
    controller.abort();

    const error = await rejection(reported);
    expect(isApiError(error) && error.status).toBeUndefined();
  });

  it.each([
    ...FAILURES,
    [
      "the answer isn't a charge record",
      () => json({ reference: "abc", status: "paid" }),
    ],
  ] as const)("rejects when %s", async (_, answer) => {
    const { api } = setup(answer);

    const error = await rejection(report(api));

    expect(paysAnotherCharge(error)).toBe(false);
  });
});

describe("toScreenCharge", () => {
  const merchant = { address: MERCHANT, name: "Cafetería Central" };

  it("pays the logged-in merchant with the API's amount, token and concept", () => {
    expect(toScreenCharge(RECORD, merchant)).toEqual({
      reference: REFERENCE,
      link: RECORD.link,
      expiresAt: new Date(RECORD.expiresAt),
      request: {
        recipient: MERCHANT,
        amount: 1_200_000n,
        splToken: PAYMENT_TOKEN.mint,
        reference: [REFERENCE],
        label: "Cafetería Central",
        message: "Café con leche",
      },
    });
  });

  it("leaves the message out when the charge has no concept", () => {
    const record = {
      reference: RECORD.reference,
      amount: RECORD.amount,
      mint: RECORD.mint,
      status: RECORD.status,
      createdAt: RECORD.createdAt,
      expiresAt: RECORD.expiresAt,
      link: RECORD.link,
    } satisfies StoredCharge;

    expect(toScreenCharge(record, merchant).request).not.toHaveProperty(
      "message",
    );
  });
});
