import { address, getBase58Decoder, signature } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createApiSessions } from "@repo/api-client/session";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";

import { reportPaymentUntilAgreed } from "#/features/charge/api/report-payment-until-agreed";

const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const REFERENCE = createReference();
const SIGNATURE = signature(
  getBase58Decoder().decode(new Uint8Array(64).fill(7)),
);

const RECORD = {
  reference: REFERENCE,
  amount: "1200000",
  mint: PAYMENT_TOKEN.mint,
  status: "pending",
  createdAt: "2026-12-04T12:00:00.000Z",
  expiresAt: "2026-12-04T12:15:00.000Z",
  link: `solana:https%3A%2F%2Fapi.test%2Fpay%2F${REFERENCE}`,
};

const PAID = {
  ...RECORD,
  status: "paid",
  paidSignature: SIGNATURE,
  paidAt: "2026-12-04T12:05:00.000Z",
};

type Answer = (signal: AbortSignal) => Response | Promise<Response>;

/** A request that never answers, but fails when aborted, like a real fetch. */
function stalls(signal: AbortSignal): Promise<Response> {
  return new Promise((_, reject) => {
    signal.addEventListener("abort", () => {
      reject(new DOMException("Aborted", "AbortError"));
    });
  });
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** The merchant client with a stubbed fetch; `answers` reply to reports in order. */
function setup(answers: Answer[]) {
  const seen: string[] = [];
  const queue = [...answers];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const { pathname } = new URL(request.url);
      seen.push(`${request.method} ${pathname}`);
      if (pathname === "/auth/merchant-session") {
        return Promise.resolve(
          json({
            token: "session-token",
            expiresAt: new Date(Date.now() + 12 * 3_600_000).toISOString(),
          }),
        );
      }
      const answer = queue.shift();
      if (answer === undefined) {
        return Promise.reject(new Error("Unexpected report"));
      }
      return Promise.resolve(answer(request.signal));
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

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function report(
  api: ReturnType<typeof setup>["api"],
  retryDelaysMs?: number[],
) {
  return reportPaymentUntilAgreed(api, REFERENCE, SIGNATURE, {
    abortSignal: new AbortController().signal,
    retryDelaysMs,
  });
}

describe("reportPaymentUntilAgreed", () => {
  it("agrees at the first report", async () => {
    const { api, seen } = setup([() => json(PAID)]);

    await expect(report(api, [])).resolves.toBe("agreed");
    expect(seen).toEqual([
      "POST /auth/merchant-session",
      `POST /charges/${REFERENCE}/payment`,
    ]);
  });

  it("retries while the API hasn't marked the charge paid", async () => {
    const { api, seen } = setup([
      () => json(RECORD),
      () => Promise.reject(new TypeError("offline")),
      () => json(PAID),
    ]);

    const agreed = report(api, [250, 500]);
    await vi.runAllTimersAsync();

    await expect(agreed).resolves.toBe("agreed");
    expect(seen).toEqual([
      "POST /auth/merchant-session",
      `POST /charges/${REFERENCE}/payment`,
      `POST /charges/${REFERENCE}/payment`,
      `POST /charges/${REFERENCE}/payment`,
    ]);
  });

  it("gives up after the last retry", async () => {
    const { api, seen } = setup([() => json(RECORD), () => json(RECORD)]);

    const agreed = report(api, [250]);
    await vi.runAllTimersAsync();

    await expect(agreed).resolves.toBe("unanswered");
    expect(seen).toHaveLength(3);
  });

  it("stops when the charge is paid by another signature", async () => {
    const { api, seen } = setup([
      () =>
        json({
          ...PAID,
          paidSignature: getBase58Decoder().decode(new Uint8Array(64).fill(8)),
        }),
    ]);

    await expect(report(api, [250])).resolves.toBe("paid-by-another");
    expect(seen).toHaveLength(2);
  });

  it("gives up when the session never opens", async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL | Request, init?: RequestInit) => {
        const request = new Request(input, init);
        seen.push(new URL(request.url).pathname);
        // The session request never answers, and gets no signal.
        return new Promise<Response>(() => {});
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

    const outcome = reportPaymentUntilAgreed(api, REFERENCE, SIGNATURE, {
      abortSignal: new AbortController().signal,
      retryDelaysMs: [250],
      attemptTimeoutMs: 1000,
    });
    await vi.advanceTimersByTimeAsync(2 * 1000 + 250);

    await expect(outcome).resolves.toBe("unanswered");
  });

  it("stops at a refusal: the payment pays another charge", async () => {
    const { api, seen } = setup([
      () => json({ error: "payment_pays_another_charge" }, 409),
    ]);

    await expect(report(api, [250, 500])).resolves.toBe("rejected");
    expect(seen).toEqual([
      "POST /auth/merchant-session",
      `POST /charges/${REFERENCE}/payment`,
    ]);
  });

  it("stops when the caller aborts", async () => {
    const { api } = setup([() => json(RECORD), () => json(RECORD)]);
    const controller = new AbortController();

    const agreed = reportPaymentUntilAgreed(api, REFERENCE, SIGNATURE, {
      abortSignal: controller.signal,
      retryDelaysMs: [10_000],
    });
    await vi.advanceTimersByTimeAsync(0);
    controller.abort();

    await expect(agreed).resolves.toBe("unanswered");
  });

  it("stops at once when the caller aborts during a request", async () => {
    const { api, seen } = setup([() => new Promise<Response>(() => {})]);
    const controller = new AbortController();

    const agreed = reportPaymentUntilAgreed(api, REFERENCE, SIGNATURE, {
      abortSignal: controller.signal,
      attemptTimeoutMs: 10_000,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toHaveLength(2);
    controller.abort();

    await expect(agreed).resolves.toBe("unanswered");
  });

  it("gives up on a stalled request and tries again", async () => {
    const { api, seen } = setup([stalls, () => json(PAID)]);

    const agreed = reportPaymentUntilAgreed(api, REFERENCE, SIGNATURE, {
      abortSignal: new AbortController().signal,
      retryDelaysMs: [250],
      attemptTimeoutMs: 1000,
    });
    await vi.runAllTimersAsync();

    await expect(agreed).resolves.toBe("agreed");
    expect(seen).toEqual([
      "POST /auth/merchant-session",
      `POST /charges/${REFERENCE}/payment`,
      `POST /charges/${REFERENCE}/payment`,
    ]);
  });

  it("is unanswered when every attempt stalls", async () => {
    const { api, seen } = setup([stalls, stalls, stalls]);

    const agreed = reportPaymentUntilAgreed(api, REFERENCE, SIGNATURE, {
      abortSignal: new AbortController().signal,
      retryDelaysMs: [250, 500],
      attemptTimeoutMs: 1000,
    });
    // Three deadlines and two waits: bounded, whatever the API does.
    await vi.advanceTimersByTimeAsync(3 * 1000 + 250 + 500);

    await expect(agreed).resolves.toBe("unanswered");
    expect(seen).toHaveLength(4);
  });

  it("never rejects when the API fails", async () => {
    const { api } = setup([() => Promise.reject(new TypeError("offline"))]);

    await expect(report(api, [])).resolves.toBe("unanswered");
  });
});
