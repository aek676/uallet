import { address } from "@solana/kit";
import { Elysia } from "elysia";
import { describe, expect, it, vi } from "vitest";

import { newAccountNumber } from "#/lib/account-number";
import { createEmailProofs } from "#/lib/email/proof";
import { newSecretToken } from "#/lib/secret-token";
import { createSessionTokens } from "#/lib/session-token";
import { createStudentCookie, studentAuth } from "#/plugins/student-auth";

const KEY = crypto.getRandomValues(new Uint8Array(32));
const ACCOUNT = newAccountNumber();
const { token: TOKEN } = newSecretToken();

function makeApp({ secure = false } = {}) {
  const studentCookie = createStudentCookie({ secure });
  const findSession = vi.fn<
    (token: string) => Promise<typeof ACCOUNT | undefined>
  >((token) => Promise.resolve(token === TOKEN ? ACCOUNT : undefined));
  const app = new Elysia()
    .use(studentAuth(studentCookie, findSession))
    .get("/me", ({ account, sessionToken }) => ({ account, sessionToken }), {
      student: true,
    })
    .post("/write", ({ cookie }) => {
      studentCookie.write(cookie, TOKEN);
      return "ok";
    })
    .post("/clear", ({ cookie }) => {
      studentCookie.clear(cookie);
      return "ok";
    });
  const send = (path: string, headers: Record<string, string> = {}) =>
    app.handle(
      new Request(`http://localhost${path}`, {
        method: path === "/me" ? "GET" : "POST",
        headers,
      }),
    );
  return { findSession, send };
}

describe("createStudentCookie", () => {
  it.each([
    [
      true,
      `__Host-uallet-student=${TOKEN}; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Strict`,
    ],
    [
      false,
      `uallet-student=${TOKEN}; Max-Age=2592000; Path=/; HttpOnly; SameSite=Strict`,
    ],
  ])("sets the token for 30 days (secure: %s)", async (secure, expected) => {
    const { send } = makeApp({ secure });

    const response = await send("/write");

    expect(response.headers.getSetCookie()).toEqual([expected]);
  });

  it.each([
    [
      true,
      "__Host-uallet-student=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict",
    ],
    [false, "uallet-student=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict"],
  ])(
    "clears it, even if the request had none (secure: %s)",
    async (secure, expected) => {
      const { send } = makeApp({ secure });

      const response = await send("/clear");

      expect(response.headers.getSetCookie()).toEqual([expected]);
    },
  );
});

describe("studentAuth", () => {
  it.each([
    [true, "__Host-uallet-student"],
    [false, "uallet-student"],
  ])(
    "resolves the account of the cookie's session (secure: %s)",
    async (secure, name) => {
      const { send } = makeApp({ secure });

      const response = await send("/me", { cookie: `${name}=${TOKEN}` });

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        account: ACCOUNT,
        sessionToken: TOKEN,
      });
      expect(response.headers.getSetCookie()).toEqual([]);
    },
  );

  it("takes only the `__Host-` cookie when secure", async () => {
    const { send } = makeApp({ secure: true });

    const response = await send("/me", { cookie: `uallet-student=${TOKEN}` });

    expect(response.status).toBe(401);
  });

  it("answers 401 to anything else", async () => {
    const { send } = makeApp();
    const proof = await createEmailProofs(KEY).sign(ACCOUNT);
    const wallet = await createSessionTokens({ key: KEY, kind: "wallet" }).sign(
      address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct"),
    );

    const responses = await Promise.all(
      [
        {},
        { cookie: "uallet-student=" },
        { cookie: `uallet-student=${newSecretToken().token}` },
        { cookie: `uallet-student=${proof.token}` },
        { cookie: `uallet-student=${wallet.token}` },
        { authorization: `Bearer ${TOKEN}` },
      ].map((headers) => send("/me", headers)),
    );

    expect(responses.map(({ status }) => status)).toEqual(
      Array.from({ length: 6 }, () => 401),
    );
    await expect(
      Promise.all(responses.map((response) => response.json())),
    ).resolves.toStrictEqual(
      Array.from({ length: 6 }, () => ({ error: "invalid_session" })),
    );
    expect(responses.flatMap((r) => r.headers.getSetCookie())).toEqual([]);
  });

  it("is refused by the other kinds of session, as their token", async () => {
    const wallet = createSessionTokens({ key: KEY, kind: "wallet" });

    await expect(wallet.verify(TOKEN)).resolves.toBeUndefined();
    await expect(createEmailProofs(KEY).verify(TOKEN)).resolves.toBeUndefined();
  });
});
