import { address } from "@solana/kit";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@repo/api-client/errors";
import { ApiSessionError, createApiSessions } from "@repo/api-client/session";

import {
  getMerchant,
  merchantCheckFromData,
  merchantCheckFromError,
} from "#/api/get-merchant";

const BASE_URL = "https://api.test";
const MERCHANT = address("11111111111111111111111111111111");
const OTHER = address("SysvarRent111111111111111111111111111111111");

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const SESSION = json({
  token: "session-token",
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
});

type Routes = {
  session?: () => Response;
  me?: () => Response;
};

function setup({
  session = () => SESSION.clone(),
  me = () => json({ name: "Cafetería Central", address: MERCHANT }),
}: Routes) {
  const requests: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const request = new Request(input, init);
      const { pathname } = new URL(request.url);
      requests.push(`${request.method} ${pathname}`);
      if (pathname === "/auth/merchant-session") {
        return Promise.resolve(session());
      }
      if (pathname === "/merchant/me") return Promise.resolve(me());
      return Promise.resolve(json({ error: "not_found" }, 404));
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
  /** `getMerchant`, read as the login gate reads it. */
  const check = () =>
    getMerchant({ api }).then(
      (data) => merchantCheckFromData(MERCHANT, data),
      merchantCheckFromError,
    );
  return { check, requests };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getMerchant, as a check", () => {
  it("reads the merchant, with the name of its attestation", async () => {
    const { check, requests } = setup({});

    await expect(check()).resolves.toEqual({
      status: "merchant",
      merchant: { address: MERCHANT, name: "Cafetería Central" },
    });
    expect(requests).toEqual([
      "POST /auth/merchant-session",
      "GET /merchant/me",
    ]);
  });

  it("is not a merchant when the API refuses the session", async () => {
    const { check, requests } = setup({
      session: () => json({ error: "not_a_merchant" }, 403),
    });

    await expect(check()).resolves.toEqual({
      status: "not-a-merchant",
    });
    expect(requests).toEqual(["POST /auth/merchant-session"]);
  });

  it("is not a merchant when the route answers 403", async () => {
    const { check } = setup({
      me: () => json({ error: "not_a_merchant" }, 403),
    });

    await expect(check()).resolves.toEqual({
      status: "not-a-merchant",
    });
  });

  it("is expired when the identity token is refused", async () => {
    const { check } = setup({
      session: () => json({ error: "invalid_token" }, 401),
    });

    await expect(check()).resolves.toEqual({
      status: "error",
      reason: "expired",
    });
  });

  it.each([
    [
      "the session is rate-limited",
      { session: () => json({ error: "rate_limited" }, 429) },
    ],
    [
      "the registry can't be read",
      { session: () => json({ error: "rpc_unavailable" }, 503) },
    ],
    [
      "the route can't read the registry",
      { me: () => json({ error: "rpc_unavailable" }, 503) },
    ],
    [
      "the route keeps refusing the session",
      { me: () => json({ error: "invalid_session" }, 401) },
    ],
    [
      "a proxy answers 502",
      { me: () => new Response("Bad Gateway", { status: 502 }) },
    ],
    [
      "the session is for another address",
      { me: () => json({ name: "Other", address: OTHER }) },
    ],
  ] satisfies [string, Routes][])(
    "is unavailable when %s",
    async (_, routes) => {
      const { check } = setup(routes);

      await expect(check()).resolves.toEqual({
        status: "error",
        reason: "unavailable",
      });
    },
  );

  it("is unavailable when the API is unreachable", async () => {
    const { check } = setup({});
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );

    await expect(check()).resolves.toEqual({
      status: "error",
      reason: "unavailable",
    });
  });
});

describe("merchantCheckFromError", () => {
  it("is not a merchant on the route's 403", () => {
    const response = new Response(null, { status: 403 });
    expect(merchantCheckFromError(new ApiError("403", { response }))).toEqual({
      status: "not-a-merchant",
    });
  });

  it("only reads the session's refusal when there was no response", () => {
    const cause = new ApiSessionError("expired", { status: 401 });
    expect(merchantCheckFromError(new ApiError("x", { cause }))).toEqual({
      status: "error",
      reason: "expired",
    });
  });

  it("is unavailable for anything that isn't an ApiError", () => {
    expect(merchantCheckFromError(new TypeError("boom"))).toEqual({
      status: "error",
      reason: "unavailable",
    });
  });
});
