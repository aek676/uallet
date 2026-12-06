import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { createApiClient, type Fetcher } from "./client";
import { ApiError, isApiError, unwrap } from "./errors";
import { ApiSessionError } from "./session";

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function clientAnswering(answer: Fetcher) {
  return createApiClient({
    baseUrl: "https://api.test",
    fetcher: vi.fn<Fetcher>(answer),
  });
}

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!isApiError(error)) throw new Error("Expected an ApiError");
  return error;
}

describe("unwrap", () => {
  it("answers the route's data, typed", async () => {
    const api = clientAnswering(() =>
      Promise.resolve(json({ address: "a", name: "Cafetería" })),
    );

    const data = await api.merchant.me.get().then(unwrap);

    expectTypeOf(data).toEqualTypeOf<{ address: string; name: string }>();
    expect(data).toEqual({ address: "a", name: "Cafetería" });
  });

  it("throws the status, the code and the body of an HTTP error", async () => {
    const api = clientAnswering(() =>
      Promise.resolve(json({ error: "charge_not_found" }, 404)),
    );

    const error = await rejection(
      api.charges({ reference: "r" }).get().then(unwrap),
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(404);
    expect(error.code).toBe("charge_not_found");
    expect(error.body).toEqual({ error: "charge_not_found" });
    expect(error.response?.status).toBe(404);
  });

  it("has no code when the body has none", async () => {
    const api = clientAnswering(() =>
      Promise.resolve(new Response("Bad Gateway", { status: 502 })),
    );

    const error = await rejection(api.merchant.me.get().then(unwrap));

    expect(error.status).toBe(502);
    expect(error.code).toBeUndefined();
  });

  it("reads Retry-After", async () => {
    const api = clientAnswering(() =>
      Promise.resolve(
        json({ error: "rate_limited" }, 429, { "retry-after": "3" }),
      ),
    );

    const error = await rejection(api.merchant.me.get().then(unwrap));

    expect(error.code).toBe("rate_limited");
    expect(error.retryAfterMs).toBe(3000);
  });

  it("keeps what failed when the API didn't answer", async () => {
    const refused = new ApiSessionError("refused", {
      status: 403,
      code: "not_a_merchant",
    });
    const api = clientAnswering(() => Promise.reject(refused));

    const error = await rejection(api.merchant.me.get().then(unwrap));

    expect(error.status).toBeUndefined();
    expect(error.code).toBeUndefined();
    expect(error.response).toBeUndefined();
    expect(error.cause).toBe(refused);
  });
});

describe("isApiError", () => {
  it("is only an ApiError", () => {
    expect(isApiError(new ApiError("x"))).toBe(true);
    expect(isApiError(new Error("x"))).toBe(false);
    expect(isApiError({ status: 404 })).toBe(false);
  });
});
