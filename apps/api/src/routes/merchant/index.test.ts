import { address, type MaybeEncodedAccount } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getMerchantAttestationAddress } from "@repo/payments/merchant-registry";
import { merchantAttestationAccount } from "@repo/payments/testing/merchant-attestation";

import { log } from "#/lib/logger";
import { createMerchantLookup } from "#/lib/merchant-lookup";
import { createSessionTokens, type SessionTokens } from "#/lib/session-token";
import type { FetchAccount } from "#/lib/solana-rpc";
import { spyOnRequestLogs } from "#/lib/testing/log-spy";
import { merchantAuth } from "#/plugins/merchant-auth";
import { merchantRoutes } from "#/routes/merchant/index";

const MERCHANT = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
const ATTESTATION = await getMerchantAttestationAddress(MERCHANT);
const NOW = new Date("2026-11-28T12:00:00Z");

const registered = (name = "Cafetería Central"): MaybeEncodedAccount =>
  merchantAttestationAccount({
    merchant: MERCHANT,
    address: ATTESTATION,
    name,
  });
const missing: MaybeEncodedAccount = { exists: false, address: ATTESTATION };

let logs: ReturnType<typeof spyOnRequestLogs>;

beforeEach(() => {
  vi.setSystemTime(NOW);
  logs = spyOnRequestLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const after = (ms: number) => {
  vi.setSystemTime(new Date(NOW.getTime() + ms));
};

/** The feature as `src/app.ts` builds it, with the registry behind `fetchAccount`. */
function makeApp(account: MaybeEncodedAccount = registered()) {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sessions = createSessionTokens({ key, kind: "merchant" });
  const fetchAccount = vi.fn<FetchAccount>(() => Promise.resolve(account));
  const app = merchantRoutes({
    merchantAuth: merchantAuth({
      sessions,
      findMerchant: createMerchantLookup({ fetchAccount }),
    }),
  });
  return { app, key, sessions, fetchAccount };
}

async function getMe(
  { app, sessions }: ReturnType<typeof makeApp>,
  {
    signer = sessions,
    token,
  }: { signer?: SessionTokens; token?: string | null } = {},
) {
  const headers = new Headers();
  const bearer =
    token === undefined ? (await signer.sign(MERCHANT)).token : token;
  if (bearer !== null) headers.set("authorization", `Bearer ${bearer}`);
  const response = await app.handle(
    new Request("http://localhost/merchant/me", { headers }),
  );
  const body: unknown = await response.json();
  return { status: response.status, body };
}

describe("GET /merchant/me", () => {
  it("returns the merchant, with its name from the attestation", async () => {
    expect(await getMe(makeApp())).toEqual({
      status: 200,
      body: { name: "Cafetería Central", address: MERCHANT },
    });
  });

  it("needs a session", async () => {
    expect(await getMe(makeApp(), { token: null })).toEqual({
      status: 401,
      body: { error: "invalid_session" },
    });
  });

  it("doesn't take a wallet session, though it's signed with the same key", async () => {
    const setup = makeApp();
    const signer = createSessionTokens({ key: setup.key, kind: "wallet" });
    expect(await getMe(setup, { signer })).toEqual({
      status: 401,
      body: { error: "invalid_session" },
    });
    expect(setup.fetchAccount).not.toHaveBeenCalled();
  });

  it("rejects a tampered session", async () => {
    const setup = makeApp();
    const { token } = await setup.sessions.sign(MERCHANT);
    expect(await getMe(setup, { token: `${token}x` })).toMatchObject({
      status: 401,
    });
  });

  it("rejects a session after its 12 hours", async () => {
    const setup = makeApp();
    const { token } = await setup.sessions.sign(MERCHANT);
    after(12 * 60 * 60 * 1000);
    expect(await getMe(setup, { token })).toEqual({
      status: 401,
      body: { error: "invalid_session" },
    });
  });

  it("refuses a session of an address that isn't registered, and logs it", async () => {
    expect(await getMe(makeApp(missing))).toEqual({
      status: 403,
      body: { error: "not_a_merchant" },
    });
    expect(logs.warn).toHaveBeenCalledWith(
      { address: MERCHANT, reason: "missing" },
      "Merchant session of an unregistered address",
    );
  });

  it("refuses a removed merchant once the cached lookup expires", async () => {
    const setup = makeApp();
    const { token } = await setup.sessions.sign(MERCHANT);
    expect((await getMe(setup, { token })).status).toBe(200);

    setup.fetchAccount.mockResolvedValue(missing);
    after(59_000);
    expect((await getMe(setup, { token })).status).toBe(200);
    after(61_000);
    expect(await getMe(setup, { token })).toEqual({
      status: 403,
      body: { error: "not_a_merchant" },
    });
  });

  it("shows a rename once the cached lookup expires", async () => {
    const setup = makeApp();
    const { token } = await setup.sessions.sign(MERCHANT);
    await getMe(setup, { token });

    setup.fetchAccount.mockResolvedValue(registered("Bar Nuevo"));
    after(61_000);
    expect(await getMe(setup, { token })).toEqual({
      status: 200,
      body: { name: "Bar Nuevo", address: MERCHANT },
    });
  });

  it("answers 503 when it can't read the registry, and logs it", async () => {
    const setup = makeApp();
    const cause = new Error("RPC down");
    setup.fetchAccount.mockRejectedValue(cause);
    expect(await getMe(setup)).toEqual({
      status: 503,
      body: { error: "rpc_unavailable" },
    });
    expect(logs.warn).toHaveBeenCalledWith(
      { address: MERCHANT, err: cause },
      "Couldn't read the merchant registry",
    );
  });

  it("doesn't need the RPC while the lookup is cached", async () => {
    const setup = makeApp();
    const { token } = await setup.sessions.sign(MERCHANT);
    await getMe(setup, { token });

    setup.fetchAccount.mockRejectedValue(new Error("RPC down"));
    after(30_000);
    expect((await getMe(setup, { token })).status).toBe(200);
    expect(setup.fetchAccount).toHaveBeenCalledTimes(1);
  });

  it("doesn't answer with an unexpected error's message, but logs it", async () => {
    const error = vi.spyOn(log, "error").mockImplementation(() => undefined);
    const setup = makeApp();
    const cause = new Error("a secret");
    vi.spyOn(setup.sessions, "verify").mockRejectedValueOnce(cause);

    expect(await getMe(setup)).toEqual({
      status: 500,
      body: { error: "internal_error" },
    });
    // The request's line is logged after the response.
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledWith(
        expect.objectContaining({ status: 500, err: cause }),
        "Request failed",
      );
    });
  });
});
