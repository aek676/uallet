import { address, getBase58Decoder, signature } from "@solana/kit";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApiSessions } from "@repo/api-client/session";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import { encodeChargeLink } from "@repo/payments/solana-pay";

import { cancelStoredCharge } from "#/features/charge/api/cancel-charge";
import { type StoredCharge } from "#/features/charge/api/charge-schemas";
import { createStoredCharge } from "#/features/charge/api/create-charge";
import { readStoredCharge } from "#/features/charge/api/get-charge";
import { reportStoredChargePayment } from "#/features/charge/api/report-charge-payment";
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
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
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

describe("createStoredCharge", () => {
  it("posts the amount and concept with the merchant session", async () => {
    const { api, seen } = setup(() =>
      json({
        reference: REFERENCE,
        link: RECORD.link,
        expiresAt: RECORD.expiresAt,
      }),
    );

    await expect(
      createStoredCharge(api, {
        amount: 1_200_000n,
        concept: "Café con leche",
      }),
    ).resolves.toEqual({
      ok: true,
      reference: REFERENCE,
      link: RECORD.link,
      expiresAt: new Date(RECORD.expiresAt),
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
    const { api, seen } = setup(() =>
      json({
        reference: REFERENCE,
        link: RECORD.link,
        expiresAt: RECORD.expiresAt,
      }),
    );

    await createStoredCharge(api, { amount: 1_200_000n });

    expect(seen[1]?.body).toEqual({ amount: "1200000" });
  });

  it.each(["invalid_amount", "invalid_concept"] as const)(
    "reads the API's %s",
    async (code) => {
      const { api } = setup(() => json({ error: code }, 400));

      await expect(createStoredCharge(api, { amount: 1n })).resolves.toEqual({
        ok: false,
        error: code,
      });
    },
  );

  it.each([
    ["the API is unreachable", () => Promise.reject(new TypeError("offline"))],
    ["the API answers 429", () => json({ error: "rate_limited" }, 429)],
    ["the API answers 503", () => json({ error: "rpc_unavailable" }, 503)],
    ["the answer isn't a charge", () => json({ reference: "abc" })],
  ] as const)("is unavailable when %s", async (_, answer) => {
    const { api } = setup(answer);

    await expect(createStoredCharge(api, { amount: 1n })).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("readStoredCharge", () => {
  it("reads a pending charge", async () => {
    const { api, seen } = setup(() => json(RECORD));

    await expect(readStoredCharge(api, REFERENCE)).resolves.toEqual({
      ok: true,
      record: RECORD,
    });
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

      await expect(readStoredCharge(api, REFERENCE)).resolves.toMatchObject({
        ok: true,
        record: { status },
      });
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

    await expect(readStoredCharge(api, REFERENCE)).resolves.toEqual({
      ok: true,
      record: paid,
    });
  });

  it("is not-found when the API doesn't know the charge", async () => {
    const { api } = setup(() => json({ error: "charge_not_found" }, 404));

    await expect(readStoredCharge(api, REFERENCE)).resolves.toEqual({
      ok: false,
      error: "not-found",
    });
  });

  it.each([
    ["the API is unreachable", () => Promise.reject(new TypeError("offline"))],
    ["the API answers 429", () => json({ error: "rate_limited" }, 429)],
    ["the API answers 503", () => json({ error: "rpc_unavailable" }, 503)],
    ["the amount isn't base units", () => json({ ...RECORD, amount: "12.5" })],
    [
      "the reference isn't an address",
      () => json({ ...RECORD, reference: "x" }),
    ],
    ["the status is unknown", () => json({ ...RECORD, status: "lost" })],
    ["the link is missing", () => json({ ...RECORD, link: undefined })],
  ] as const)("is unavailable when %s", async (_, answer) => {
    const { api } = setup(answer);

    await expect(readStoredCharge(api, REFERENCE)).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("cancelStoredCharge", () => {
  it("cancels the charge and keeps its answer out of the result", async () => {
    const { api, seen } = setup(() => json({ ...RECORD, status: "cancelled" }));

    await expect(cancelStoredCharge(api, REFERENCE)).resolves.toEqual({
      ok: true,
    });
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

      await expect(cancelStoredCharge(api, REFERENCE)).resolves.toEqual({
        ok: false,
        error: "not-cancellable",
        status,
      });
    },
  );

  it("is not-found when the API doesn't know the charge", async () => {
    const { api } = setup(() => json({ error: "charge_not_found" }, 404));

    await expect(cancelStoredCharge(api, REFERENCE)).resolves.toEqual({
      ok: false,
      error: "not-found",
    });
  });

  it.each([
    ["the API is unreachable", () => Promise.reject(new TypeError("offline"))],
    ["the API answers 429", () => json({ error: "rate_limited" }, 429)],
    ["the API answers 503", () => json({ error: "rpc_unavailable" }, 503)],
    ["the 409 isn't a refusal", () => json({ error: "other" }, 409)],
  ] as const)("is unavailable when %s", async (_, answer) => {
    const { api } = setup(answer);

    await expect(cancelStoredCharge(api, REFERENCE)).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
  });
});

describe("reportStoredChargePayment", () => {
  it("posts the signature with the merchant session and reads the record", async () => {
    const paid = {
      ...RECORD,
      status: "paid",
      paidSignature: PAID_SIGNATURE,
      paidAt: "2026-12-04T12:05:00.000Z",
    };
    const { api, seen } = setup(() => json(paid));

    await expect(
      reportStoredChargePayment(api, REFERENCE, PAID_SIGNATURE),
    ).resolves.toEqual({ ok: true, record: paid });
    expect(seen.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /auth/merchant-session",
      `POST /charges/${REFERENCE}/payment`,
    ]);
    expect(seen[1]).toMatchObject({
      authorization: "Bearer session-token",
      body: { signature: PAID_SIGNATURE },
    });
  });

  it("is not-found when the API doesn't know the charge", async () => {
    const { api } = setup(() => json({ error: "charge_not_found" }, 404));

    await expect(
      reportStoredChargePayment(api, REFERENCE, PAID_SIGNATURE),
    ).resolves.toEqual({ ok: false, error: "not-found" });
  });

  it("says when the transaction already paid another charge", async () => {
    const { api } = setup(() =>
      json({ error: "payment_pays_another_charge" }, 409),
    );

    await expect(
      reportStoredChargePayment(api, REFERENCE, PAID_SIGNATURE),
    ).resolves.toEqual({ ok: false, error: "pays-another-charge" });
  });

  it("is unavailable when a 409 isn't that refusal", async () => {
    const { api } = setup(() => json({ error: "other" }, 409));

    await expect(
      reportStoredChargePayment(api, REFERENCE, PAID_SIGNATURE),
    ).resolves.toEqual({ ok: false, error: "unavailable" });
  });

  it("passes its signal to the request: an abort is unavailable", async () => {
    const { api, seen } = setup(
      ({ signal }) =>
        new Promise<Response>((_, reject) => {
          signal.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    );
    const controller = new AbortController();

    const reported = reportStoredChargePayment(
      api,
      REFERENCE,
      PAID_SIGNATURE,
      controller.signal,
    );
    await vi.waitFor(() => {
      expect(seen).toHaveLength(2);
    });
    controller.abort();

    await expect(reported).resolves.toEqual({
      ok: false,
      error: "unavailable",
    });
  });

  it.each([
    ["the API is unreachable", () => Promise.reject(new TypeError("offline"))],
    ["the API answers 429", () => json({ error: "rate_limited" }, 429)],
    ["the API answers 503", () => json({ error: "rpc_unavailable" }, 503)],
    [
      "the answer isn't a charge record",
      () => json({ reference: "abc", status: "paid" }),
    ],
  ] as const)("is unavailable when %s", async (_, answer) => {
    const { api } = setup(answer);

    await expect(
      reportStoredChargePayment(api, REFERENCE, PAID_SIGNATURE),
    ).resolves.toEqual({ ok: false, error: "unavailable" });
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
