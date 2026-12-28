import { address } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { log } from "#/lib/logger";
import { createSessionTokens, type SessionTokens } from "#/lib/session-token";
import { sessionAuth } from "#/plugins/session-auth";
import { walletRoutes } from "#/routes/wallet/index";

const USER = address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct");
const OTHER = address("FB4F7rai1R7f6BUWWaZvdeni2Uses1Tz1Sm5yWEfYP5o");
const NOW = new Date("2026-11-28T12:00:00Z");

beforeEach(() => {
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** The feature as `src/app.ts` builds it, with a new session key each time. */
function makeApp() {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const sessions = createSessionTokens({ key, kind: "wallet" });
  const app = walletRoutes({ sessionAuth: sessionAuth(sessions) });
  return { app, key, sessions };
}

async function getMe(
  { app, sessions }: ReturnType<typeof makeApp>,
  {
    signer = sessions,
    token,
  }: { signer?: SessionTokens; token?: string | null } = {},
) {
  const headers = new Headers();
  const bearer = token === undefined ? (await signer.sign(USER)).token : token;
  if (bearer !== null) headers.set("authorization", `Bearer ${bearer}`);
  const response = await app.handle(
    new Request("http://localhost/wallet/me", { headers }),
  );
  const body: unknown = await response.json();
  return { status: response.status, body };
}

const unauthorized = { status: 401, body: { error: "invalid_session" } };

describe("GET /wallet/me", () => {
  it("returns the session's address", async () => {
    expect(await getMe(makeApp())).toEqual({
      status: 200,
      body: { address: USER },
    });
  });

  it("rejects a request without a session", async () => {
    expect(await getMe(makeApp(), { token: null })).toEqual(unauthorized);
  });

  it("rejects a tampered session", async () => {
    const setup = makeApp();
    const { token } = await setup.sessions.sign(USER);
    const [header = "", , signature = ""] = token.split(".");
    const payload = Buffer.from(
      JSON.stringify({ sub: OTHER, exp: NOW.getTime() / 1000 + 3600 }),
    ).toString("base64url");

    expect(
      await getMe(setup, { token: `${header}.${payload}.${signature}` }),
    ).toEqual(unauthorized);
  });

  it("rejects a session signed with another key", async () => {
    expect(await getMe(makeApp(), { signer: makeApp().sessions })).toEqual(
      unauthorized,
    );
  });

  it("rejects an expired session", async () => {
    const setup = makeApp();
    const { token } = await setup.sessions.sign(USER);
    vi.setSystemTime(NOW.getTime() + 60 * 60 * 1000 + 1000);

    expect(await getMe(setup, { token })).toEqual(unauthorized);
  });

  it("rejects a merchant session, with the same key", async () => {
    const setup = makeApp();
    const signer = createSessionTokens({ key: setup.key, kind: "merchant" });

    expect(await getMe(setup, { signer })).toEqual(unauthorized);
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
