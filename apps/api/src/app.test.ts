import { address } from "@solana/kit";
import { describe, expect, it } from "vitest";

import { PAYMENT_TOKEN } from "@repo/payments/config";

import { app } from "#/app";
import { ENV } from "#/config/env";
import { createSessionTokens, type SessionKind } from "#/lib/session-token";

/** Elysia types a route's hooks as `any`: read them as `unknown`. */
function responseSchema(hooks: unknown): unknown {
  return typeof hooks === "object" && hooks !== null && "response" in hooks
    ? hooks.response
    : undefined;
}

// The response schema types the route for its clients and validates what it
// sends. Lint can't require it; this test can.
describe("every route", () => {
  it.each(app.routes.map((route) => [`${route.method} ${route.path}`, route]))(
    "%s declares a response schema",
    (_name, route) => {
      expect(responseSchema(route.hooks)).toBeDefined();
    },
  );
});

// The real app, with the real session key: each kind of session is refused
// on the other kind's routes before anything reaches the RPC.
describe("sessions in the composed app", () => {
  const ADDRESS = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
  // A charge Elysia's query schema accepts, so the session is what fails.
  const CHARGE = new URLSearchParams([
    ["recipient", ADDRESS],
    ["amount", "1.2"],
    ["spl-token", PAYMENT_TOKEN.mint],
    ["reference", "FB4F7rai1R7f6BUWWaZvdeni2Uses1Tz1Sm5yWEfYP5o"],
  ]).toString();

  async function bearer(kind: SessionKind) {
    const sessions = createSessionTokens({ key: ENV.sessionKey, kind });
    return `Bearer ${(await sessions.sign(ADDRESS)).token}`;
  }

  it("refuses a merchant session on the wallet's routes", async () => {
    const authorization = await bearer("merchant");
    const pay = await app.handle(
      new Request(`http://localhost/pay?${CHARGE}`, {
        method: "POST",
        headers: { authorization, "content-type": "application/json" },
        body: JSON.stringify({ account: ADDRESS }),
      }),
    );
    const read = await app.handle(
      new Request(`http://localhost/pay/${ADDRESS}`, {
        headers: { authorization },
      }),
    );
    const build = await app.handle(
      new Request(`http://localhost/pay/${ADDRESS}`, {
        method: "POST",
        headers: { authorization, "content-type": "application/json" },
        body: JSON.stringify({ account: ADDRESS }),
      }),
    );
    const me = await app.handle(
      new Request("http://localhost/wallet/me", { headers: { authorization } }),
    );
    expect([pay.status, read.status, build.status, me.status]).toEqual([
      401, 401, 401, 401,
    ]);
  });

  it.each([
    ["GET", "/merchant/me", undefined],
    ["POST", "/charges", { amount: "1200000" }],
    ["GET", `/charges/${ADDRESS}`, undefined],
    ["POST", `/charges/${ADDRESS}/cancel`, undefined],
  ])(
    "refuses a wallet session on the merchant's %s %s",
    async (method, path, body) => {
      const headers = new Headers({ authorization: await bearer("wallet") });
      if (body !== undefined) headers.set("content-type", "application/json");
      const response = await app.handle(
        new Request(`http://localhost${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      expect(response.status).toBe(401);
      expect(await response.json()).toStrictEqual({
        error: "invalid_session",
      });
    },
  );
});
