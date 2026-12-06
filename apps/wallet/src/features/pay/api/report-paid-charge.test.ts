import { address, getBase58Decoder, signature } from "@solana/kit";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApiSessions } from "@repo/api-client/session";
import { createReference } from "@repo/payments/reference";

import { reportPaidCharge } from "#/features/pay/api/report-paid-charge";

const PAYER = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");
const REFERENCE = createReference();
const SIGNATURE = signature(
  getBase58Decoder().decode(new Uint8Array(64).fill(7)),
);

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

/** The wallet client with a stubbed fetch; `handle` answers its routes. */
function setup(handle: () => Response | Promise<Response>) {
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
      if (pathname === "/auth/session") {
        return json({
          token: "session-token",
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        });
      }
      return handle();
    }),
  );
  const { apiClient } = createApiSessions({
    baseUrl: "https://api.test",
    kind: "wallet",
  });
  const api = apiClient({
    address: PAYER,
    identity: { getIdToken: () => Promise.resolve("id-token") },
  });
  return { api, seen };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("reportPaidCharge", () => {
  it("posts the signature with the wallet session", async () => {
    const { api, seen } = setup(() => json({}));

    await expect(
      reportPaidCharge({ api, reference: REFERENCE, signature: SIGNATURE }),
    ).resolves.toBe("reported");

    expect(seen.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /auth/session",
      `POST /pay/${REFERENCE}/payment`,
    ]);
    expect(seen[1]).toMatchObject({
      authorization: "Bearer session-token",
      body: { signature: SIGNATURE },
    });
  });

  it.each([
    ["the network fails", () => Promise.reject(new TypeError("offline"))],
    ["the API answers 429", () => json({ error: "rate_limited" }, 429)],
    ["the API answers 503", () => json({ error: "rpc_unavailable" }, 503)],
    [
      "the API doesn't know the charge",
      () => json({ error: "charge_not_found" }, 404),
    ],
  ] as const)("never rejects when %s", async (_, answer) => {
    const { api } = setup(answer);

    await expect(
      reportPaidCharge({ api, reference: REFERENCE, signature: SIGNATURE }),
    ).resolves.toBe("reported");
  });

  it("says when the API refuses the transaction", async () => {
    const { api } = setup(() =>
      json({ error: "payment_pays_another_charge" }, 409),
    );

    await expect(
      reportPaidCharge({ api, reference: REFERENCE, signature: SIGNATURE }),
    ).resolves.toBe("refused");
  });
});
