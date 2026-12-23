import { address } from "@solana/kit";
import { Elysia } from "elysia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { newAccountNumber } from "#/lib/account-number";
import { createEmailProofs } from "#/lib/email/proof";
import { spyOnRequestLogs } from "#/lib/testing/log-spy";
import { emailProofAuth } from "#/plugins/email-proof-auth";
import {
  createEmailCodeBudget,
  createEmailCodeCheckBudget,
  createRateLimiters,
  rateLimit,
} from "#/plugins/rate-limit";

const ADDRESS = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
const OTHER_ADDRESS = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
const REFERENCE = address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7");

let logs: ReturnType<typeof spyOnRequestLogs>;

beforeEach(() => {
  vi.setSystemTime(new Date("2026-11-28T12:00:00Z"));
  logs = spyOnRequestLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A route behind a macro that resolves `address`, as `auth` and `identity` do. */
function makeApp(limiters = createRateLimiters()) {
  const handler = vi.fn<() => string>(() => "ok");
  const app = new Elysia()
    .use(rateLimit(limiters))
    .macro({
      verified: {
        resolve: ({ headers }) => ({
          address: headers["x-payer"] === "other" ? OTHER_ADDRESS : ADDRESS,
        }),
      },
    })
    .post("/both", handler, {
      verified: true,
      rateLimit: ["merchantSession", "registryReads"],
    })
    .post("/global", handler, { rateLimit: ["registryReads"] })
    .post("/unverified", handler, { rateLimit: ["session"] })
    .post("/charge/:reference", handler, {
      verified: true,
      rateLimit: ["buildsPerCharge"],
    })
    .post("/no-reference", handler, { rateLimit: ["buildsPerCharge"] })
    .post("/email", handler, { rateLimit: ["emailCodeResend"] });
  const post = (path: string, headers?: Record<string, string>) =>
    app.handle(
      new Request(`http://localhost${path}`, {
        method: "POST",
        ...(headers === undefined ? {} : { headers }),
      }),
    );
  return { handler, post };
}

describe("rateLimit", () => {
  it("runs after the macro that verifies the address, and keys by it", async () => {
    const { handler, post } = makeApp(
      createRateLimiters({ merchantSession: { burst: 1, refillMs: 10_000 } }),
    );

    expect((await post("/both")).status).toBe(200);
    const response = await post("/both");

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("10");
    expect(await response.json()).toStrictEqual({ error: "rate_limited" });
    expect(handler).toHaveBeenCalledOnce();
    expect(logs.warn).toHaveBeenCalledExactlyOnceWith(
      { address: ADDRESS, limit: "merchantSession", retryAfter: 10 },
      "Rate limited",
    );
  });

  it("checks the limits in order, and a refused one spends none after it", async () => {
    const limiters = createRateLimiters({
      merchantSession: { burst: 1, refillMs: 10_000 },
      registryReads: { burst: 2, refillMs: 1_000 },
    });
    const { post } = makeApp(limiters);

    await post("/both");
    expect((await post("/both")).status).toBe(429);
    expect((await post("/global")).status).toBe(200);
    expect((await post("/global")).status).toBe(429);
  });

  it("doesn't need an address for a limit on all callers", async () => {
    const { post } = makeApp();
    expect((await post("/global")).status).toBe(200);
  });

  it("refuses to run a per-address limit without a verified address", async () => {
    const { handler, post } = makeApp();
    expect((await post("/unverified")).status).toBe(500);
    expect(handler).not.toHaveBeenCalled();
  });

  it("keys a per-charge limit by the reference, so payers share it", async () => {
    const { post } = makeApp(
      createRateLimiters({
        buildsPerCharge: { burst: 1, refillMs: 10_000 },
      }),
    );

    expect((await post(`/charge/${REFERENCE}`)).status).toBe(200);
    const response = await post(`/charge/${REFERENCE}`, { "x-payer": "other" });

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("10");
    expect(logs.warn).toHaveBeenCalledWith(
      expect.objectContaining({
        address: OTHER_ADDRESS,
        limit: "buildsPerCharge",
        retryAfter: 10,
      }),
      "Rate limited",
    );
  });

  it("spends nothing on a reference that isn't an address", async () => {
    const { handler, post } = makeApp(
      createRateLimiters({
        buildsPerCharge: { burst: 1, refillMs: 10_000 },
      }),
    );

    expect((await post("/charge/abc")).status).toBe(200);
    expect((await post("/charge/abc")).status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("refuses a per-charge limit on a route without the parameter", async () => {
    const { handler, post } = makeApp();
    expect((await post("/no-reference")).status).toBe(500);
    expect(handler).not.toHaveBeenCalled();
  });

  it("refuses a per-email limit, which only the service can key", async () => {
    const { handler, post } = makeApp();
    expect((await post("/email")).status).toBe(500);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("a per-account limit", () => {
  it("keys by the proof's account, and never logs it", async () => {
    const proofs = createEmailProofs(
      crypto.getRandomValues(new Uint8Array(32)),
    );
    const account = newAccountNumber();
    const [first, second] = await Promise.all(
      [account, newAccountNumber()].map((number) => proofs.sign(number)),
    );
    const app = new Elysia()
      .use(emailProofAuth(proofs))
      .use(
        rateLimit(
          createRateLimiters({
            studentWallet: { burst: 1, refillMs: 10_000 },
          }),
        ),
      )
      .post("/wallet", () => "ok", {
        emailProof: true,
        rateLimit: ["studentWallet"],
      });
    const post = async (token: string | undefined) => {
      const response = await app.handle(
        new Request("http://localhost/wallet", {
          method: "POST",
          headers: { authorization: `Bearer ${token}` },
        }),
      );
      return response.status;
    };

    expect(await post(first?.token)).toBe(200);
    expect(await post(first?.token)).toBe(429);
    expect(await post(second?.token)).toBe(200);
    expect(logs.warn).toHaveBeenCalledExactlyOnceWith(
      { address: undefined, limit: "studentWallet", retryAfter: 10 },
      "Rate limited",
    );
    expect(JSON.stringify(logs.warn.mock.calls)).not.toContain(account);
  });

  it("refuses to run without a verified account", async () => {
    const handler = vi.fn<() => string>(() => "ok");
    const app = new Elysia()
      .use(rateLimit(createRateLimiters()))
      .post("/wallet", handler, { rateLimit: ["studentWallet"] });

    const response = await app.handle(
      new Request("http://localhost/wallet", { method: "POST" }),
    );

    expect(response.status).toBe(500);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("createEmailCodeBudget", () => {
  it("allows one code a minute per email", () => {
    const spend = createEmailCodeBudget(createRateLimiters());

    expect(spend("a")).toEqual({ ok: true });
    expect(spend("a")).toEqual({ ok: false, retryAfter: 60 });
    expect(spend("b")).toEqual({ ok: true });
    vi.setSystemTime(Date.now() + 60_000);
    expect(spend("a")).toEqual({ ok: true });
  });

  it("allows at most 5 codes an hour per email", () => {
    const spend = createEmailCodeBudget(createRateLimiters());

    for (let code = 0; code < 5; code++) {
      expect(spend("a")).toEqual({ ok: true });
      vi.setSystemTime(Date.now() + 60_000);
    }
    expect(spend("a")).toEqual({ ok: false, retryAfter: 420 });
  });

  it("has a limit for everybody", () => {
    const spend = createEmailCodeBudget(
      createRateLimiters({ emailCodesSent: { burst: 1, refillMs: 1_000 } }),
    );

    expect(spend("a")).toEqual({ ok: true });
    expect(spend("b")).toEqual({ ok: false, retryAfter: 1 });
  });
});

describe("createEmailCodeCheckBudget", () => {
  it("is one budget for everybody", () => {
    const spend = createEmailCodeCheckBudget(
      createRateLimiters({ emailCodeChecks: { burst: 2, refillMs: 1_000 } }),
    );

    expect(spend()).toEqual({ ok: true });
    expect(spend()).toEqual({ ok: true });
    expect(spend()).toEqual({ ok: false, retryAfter: 1 });
  });
});
