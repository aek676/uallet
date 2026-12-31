import { setImmediate } from "node:timers/promises";
import { inspect } from "node:util";

import { address, getBase58Decoder } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { loginChallenge } from "@repo/accounts/passkey-challenge";
import { signGuardian } from "@repo/payments/swig-wallet-creation";
import {
  createSoftwarePasskey,
  type SoftwarePasskey,
} from "@repo/payments/testing/software-passkey";
import { swigWalletAccount } from "@repo/payments/testing/swig-wallet-account";
import type { PasskeyAssertion } from "@repo/payments/webauthn";

import { newAccountNumber } from "#/lib/account-number";
import { createEmailCrypto } from "#/lib/email/crypto";
import { createEmailProofs } from "#/lib/email/proof";
import { log } from "#/lib/logger";
import type { RateLimit } from "#/lib/rate-limit";
import { hashSecretToken, newSecretToken } from "#/lib/secret-token";
import { createFakeSwigChain } from "#/lib/testing/fake-swig-chain";
import { createWalletAddresses } from "#/lib/wallet-address";
import { emailProofAuth } from "#/plugins/email-proof-auth";
import {
  createLoginBudget,
  createRateLimiters,
  rateLimit,
} from "#/plugins/rate-limit";
import { createStudentCookie, studentAuth } from "#/plugins/student-auth";
import type { EmailCodeService } from "#/routes/accounts/email-code-service";
import { accountsRoutes } from "#/routes/accounts/index";
import { createStudentSessionService } from "#/routes/accounts/session-service";
import { createMemoryAccountsRepository } from "#/routes/accounts/testing/memory-repository";
import {
  unusedDeletion,
  unusedWallets,
} from "#/routes/accounts/testing/unused-wallet-deps";

const NOW = new Date("2026-12-20T12:00:00Z");
const EMAIL = "ana@inlumine.ual.es";
const KEY = new Uint8Array(32).fill(7);
const FEE_PAYER = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
const walletAddresses = createWalletAddresses(new Uint8Array(32).fill(9));
const emailCrypto = createEmailCrypto({
  encryptionKey: new Uint8Array(32).fill(1),
  lookupKey: new Uint8Array(32).fill(2),
});

/** Every line: the handlers' and the requests' own. */
let logs: ReturnType<typeof spyOnLog>;

/** As in `wallet.test.ts`: each request's child is `log`. */
function spyOnLog() {
  vi.spyOn(log, "child").mockImplementation(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only its levels's types differ
    () => log as unknown as ReturnType<typeof log.child>,
  );
  return {
    info: vi.spyOn(log, "info").mockImplementation(() => undefined),
    warn: vi.spyOn(log, "warn").mockImplementation(() => undefined),
    error: vi.spyOn(log, "error").mockImplementation(() => undefined),
  };
}

beforeEach(() => {
  vi.setSystemTime(NOW);
  logs = spyOnLog();
});

afterEach(async () => {
  // A request's line is logged after its response: not into the next test.
  await setImmediate();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const base64Url = (bytes: ArrayLike<number>) =>
  Buffer.from(Uint8Array.from(bytes)).toString("base64url");

const assertionBody = (assertion: PasskeyAssertion) => ({
  authenticatorData: base64Url(assertion.authenticatorData),
  clientDataJson: base64Url(assertion.clientDataJson),
  signature: base64Url(assertion.signature),
});

/** What the app sends to log in with `passkey` and `nonce`. */
async function loginBody(
  passkey: SoftwarePasskey,
  nonce: string,
  { credential = 1 } = {},
) {
  const assertion = await passkey.sign(new Uint8Array(loginChallenge(nonce)));
  return {
    credentialId: base64Url(new Uint8Array(20).fill(credential)),
    nonce,
    assertion: assertionBody(assertion),
  };
}

async function setup({
  limits = {},
}: {
  limits?: Partial<
    Record<"challenges" | "studentLogin" | "studentSession", RateLimit>
  >;
} = {}) {
  const repository = createMemoryAccountsRepository();
  const chain = createFakeSwigChain();
  const limiters = createRateLimiters(limits);
  const sessions = createStudentSessionService({
    accounts: repository,
    walletAddresses,
    fetchAccount: (config) => chain.fetchAccount(config),
    emailCrypto,
    loginBudget: createLoginBudget(limiters),
  });
  const studentCookie = createStudentCookie({ secure: false });
  const app = accountsRoutes({
    // Neither the email codes' routes nor the wallet's are called.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- unused
    emailCodes: {} as EmailCodeService,
    wallets: unusedWallets,
    sessions,
    deletion: unusedDeletion,
    studentCookie,
    studentAuth: studentAuth(studentCookie, sessions.findSession),
    emailProofAuth: emailProofAuth(createEmailProofs(KEY)),
    rateLimit: rateLimit(limiters),
  });

  /** An account with its passkey, and by default its wallet on the chain. */
  const newStudent = async ({
    email = EMAIL,
    credential = 1,
    wallet: created = true,
  } = {}) => {
    const emailHmac = emailCrypto.emailHmac(email);
    const { account } = await repository.findOrCreateAccount({
      number: newAccountNumber(),
      wallet_number: 1,
      email_hmac: emailHmac,
      email_encrypted: emailCrypto.encryptEmail(email, emailHmac),
      created_on: "2026-12-20",
    });
    const wallet = await walletAddresses(account.number, 1);
    const passkey = createSoftwarePasskey();
    await repository.savePasskey(
      new Uint8Array(20).fill(credential),
      account.number,
    );
    if (created) {
      chain.accounts.set(
        wallet.config,
        swigWalletAccount(wallet.config, passkey.publicKey),
      );
    }
    return { number: account.number, email, wallet, passkey, credential };
  };

  const send = (
    method: string,
    path: string,
    { body, token }: { body?: unknown; token?: string } = {},
  ) => {
    const headers = new Headers();
    if (token !== undefined) {
      headers.set("cookie", `uallet-student=${token}`);
    }
    if (body !== undefined) headers.set("content-type", "application/json");
    return app.handle(
      new Request(`http://localhost/accounts${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  };

  const newNonce = async () => {
    const response = await send("POST", "/challenges");
    return z.object({ nonce: z.string() }).parse(await response.json()).nonce;
  };
  const logIn = (body: unknown) => send("POST", "/session", { body });
  const me = (token?: string) =>
    send("GET", "/session", token === undefined ? {} : { token });
  const logOut = (token?: string) =>
    send("DELETE", "/session", token === undefined ? {} : { token });

  const student = await newStudent();
  /** Logs the student in, and gives the cookie's token. */
  const session = async ({ passkey, credential } = student) => {
    const response = await logIn(
      await loginBody(passkey, await newNonce(), { credential }),
    );
    expect(response.status).toBe(200);
    return tokenOf(response);
  };

  return {
    repository,
    chain,
    newStudent,
    send,
    newNonce,
    logIn,
    me,
    logOut,
    student,
    session,
  };
}

/** The session token of the answer's cookie. */
const tokenOf = (response: Response) =>
  /^uallet-student=([^;]+);/.exec(
    response.headers.get("set-cookie") ?? "",
  )?.[1] ?? "";

const cookieOf = (token: string) =>
  `uallet-student=${token}; Max-Age=2592000; Path=/; HttpOnly; SameSite=Strict`;

const CLEARED = "uallet-student=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict";

async function answer(response: Response) {
  return {
    status: response.status,
    body: z.record(z.string(), z.unknown()).parse(await response.json()),
  };
}

const failure = (status: number, error: string) => ({
  status,
  body: { error },
});

const studentAnswer = ({
  email,
  wallet,
}: {
  email: string;
  wallet: { address: string };
}) => ({ status: 200, body: { address: wallet.address, email } });

describe("POST /accounts/challenges", () => {
  it("answers a nonce for 5 minutes, and keeps only its hash", async () => {
    const { send, repository } = await setup();

    const { status, body } = await answer(await send("POST", "/challenges"));

    expect(status).toBe(200);
    expect(body).toEqual({
      nonce: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) as unknown,
      expiresAt: "2026-12-20T12:05:00.000Z",
    });
    expect([...repository.challenges.keys()]).toEqual([
      hashSecretToken(String(body["nonce"])).toHex(),
    ]);
  });

  it("has one limit for everybody", async () => {
    const { send } = await setup({
      limits: { challenges: { burst: 1, refillMs: 60_000 } },
    });
    await send("POST", "/challenges");

    const limited = await send("POST", "/challenges");

    expect(limited.headers.get("retry-after")).toBe("60");
    await expect(answer(limited)).resolves.toEqual(
      failure(429, "rate_limited"),
    );
  });
});

/** A login that must be refused without opening a session. */
async function refused(
  body: (context: Awaited<ReturnType<typeof setup>>) => Promise<unknown>,
) {
  const context = await setup();
  const response = await context.logIn(await body(context));
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(context.repository.sessions.size).toBe(0);
  return answer(response);
}

describe("POST /accounts/session", () => {
  it("logs in with the passkey, and the cookie works", async () => {
    const { logIn, me, newNonce, student } = await setup();

    const response = await logIn(
      await loginBody(student.passkey, await newNonce()),
    );
    const token = tokenOf(response);

    expect(response.headers.getSetCookie()).toEqual([cookieOf(token)]);
    await expect(answer(response)).resolves.toEqual(studentAnswer(student));
    await expect(answer(await me(token))).resolves.toEqual(
      studentAnswer(student),
    );
  });

  it("takes a challenge once", async () => {
    const { logIn, newNonce, repository, student } = await setup();
    const body = await loginBody(student.passkey, await newNonce());
    await logIn(body);

    const again = await logIn(body);

    expect(again.headers.getSetCookie()).toEqual([]);
    await expect(answer(again)).resolves.toEqual(
      failure(400, "challenge_expired"),
    );
    expect(repository.sessions.size).toBe(1);
  });

  it("refuses an expired challenge", async () => {
    const { logIn, newNonce, student } = await setup();
    const body = await loginBody(student.passkey, await newNonce());
    vi.setSystemTime(new Date(NOW.getTime() + 5 * 60_000));

    await expect(answer(await logIn(body))).resolves.toEqual(
      failure(400, "challenge_expired"),
    );
  });

  it("refuses a challenge it never gave", async () => {
    const { logIn, student } = await setup();
    const body = await loginBody(student.passkey, newSecretToken().token);

    await expect(answer(await logIn(body))).resolves.toEqual(
      failure(400, "challenge_expired"),
    );
  });

  it("opens one session for two logins at once with a challenge", async () => {
    const { logIn, newNonce, repository, student } = await setup();
    const body = await loginBody(student.passkey, await newNonce());

    const responses = await Promise.all([logIn(body), logIn(body)]);

    expect(
      responses.map(({ status }) => status).toSorted((a, b) => a - b),
    ).toEqual([200, 400]);
    expect(repository.sessions.size).toBe(1);
  });

  it("is 404 for a passkey it doesn't know", async () => {
    const { logIn, newNonce, student } = await setup();
    const body = await loginBody(student.passkey, await newNonce(), {
      credential: 2,
    });

    await expect(answer(await logIn(body))).resolves.toEqual(
      failure(404, "unknown_passkey"),
    );
  });

  it("is 404 if the passkey goes while logging in", async () => {
    const { logIn, newNonce, repository, student } = await setup();
    vi.spyOn(repository, "openSession").mockResolvedValueOnce(false);
    const body = await loginBody(student.passkey, await newNonce());

    await expect(answer(await logIn(body))).resolves.toEqual(
      failure(404, "unknown_passkey"),
    );
  });

  it("invalid_signature: another passkey's", async () => {
    await expect(
      refused(async ({ newNonce }) =>
        loginBody(createSoftwarePasskey(), await newNonce()),
      ),
    ).resolves.toEqual(failure(400, "invalid_signature"));
  });

  it("invalid_signature: no fingerprint, face or PIN", async () => {
    await expect(
      refused(async ({ chain, newNonce, student }) => {
        const passkey = createSoftwarePasskey({}, { flags: 0x19 });
        const { config } = student.wallet;
        chain.accounts.set(
          config,
          swigWalletAccount(config, passkey.publicKey),
        );
        return loginBody(passkey, await newNonce());
      }),
    ).resolves.toEqual(failure(400, "invalid_signature"));
  });

  it("invalid_signature: a signature of zeros", async () => {
    await expect(
      refused(async ({ newNonce, student }) => {
        const body = await loginBody(student.passkey, await newNonce());
        return {
          ...body,
          assertion: {
            ...body.assertion,
            signature: base64Url(new Uint8Array(64)),
          },
        };
      }),
    ).resolves.toEqual(failure(400, "invalid_signature"));
  });

  it("invalid_signature: the one that names the wallet's guardian", async () => {
    await expect(
      refused(async ({ newNonce, student }) => {
        const assertion = await signGuardian({
          config: student.wallet.config,
          feePayer: FEE_PAYER,
          passkey: student.passkey.publicKey,
          slot: 10_000n,
          sign: student.passkey.sign,
        });
        const body = await loginBody(student.passkey, await newNonce());
        return { ...body, assertion: assertionBody(assertion) };
      }),
    ).resolves.toEqual(failure(400, "invalid_signature"));
  });

  it("refuses a passkey that was replaced on the chain", async () => {
    const { logIn, newNonce, chain, student } = await setup();
    const { config } = student.wallet;
    chain.accounts.set(
      config,
      swigWalletAccount(config, createSoftwarePasskey().publicKey),
    );
    const body = await loginBody(student.passkey, await newNonce());

    await expect(answer(await logIn(body))).resolves.toEqual(
      failure(400, "invalid_signature"),
    );
  });

  it("ends the old passkey's sessions when the new one logs in", async () => {
    const { repository, chain, me, session, student } = await setup();
    const old = await session();
    const passkey = createSoftwarePasskey();
    const { config } = student.wallet;
    chain.accounts.set(config, swigWalletAccount(config, passkey.publicKey));
    await repository.savePasskey(new Uint8Array(20).fill(2), student.number);

    const token = await session({ ...student, passkey, credential: 2 });

    expect((await me(old)).status).toBe(401);
    expect((await me(token)).status).toBe(200);
    expect([...repository.passkeys.keys()]).toEqual([
      new Uint8Array(20).fill(2).toHex(),
    ]);
  });

  it("is 409 without a wallet", async () => {
    const { logIn, newNonce, newStudent } = await setup();
    const other = await newStudent({
      email: "eva@ual.es",
      credential: 2,
      wallet: false,
    });
    const body = await loginBody(other.passkey, await newNonce(), {
      credential: 2,
    });

    await expect(answer(await logIn(body))).resolves.toEqual(
      failure(409, "no_wallet"),
    );
  });

  it("is 503 when the chain can't be read, and takes the same body later", async () => {
    const { logIn, newNonce, chain, student } = await setup();
    vi.spyOn(chain, "fetchAccount").mockRejectedValueOnce(
      new TypeError(`no ${student.wallet.config}`),
    );
    const body = await loginBody(student.passkey, await newNonce());

    await expect(answer(await logIn(body))).resolves.toEqual(
      failure(503, "rpc_unavailable"),
    );
    expect(logs.warn).toHaveBeenCalledWith(
      { operation: "read the wallet", code: "TypeError" },
      "Couldn't read the chain",
    );
    await expect(answer(await logIn(body))).resolves.toEqual(
      studentAnswer(student),
    );
  });

  it("is rate limited per account, and an unknown passkey spends nothing", async () => {
    const { logIn, newNonce, newStudent, student } = await setup({
      limits: { studentLogin: { burst: 1, refillMs: 60_000 } },
    });
    const other = await newStudent({ email: "eva@ual.es", credential: 2 });
    const unknown = await loginBody(student.passkey, await newNonce(), {
      credential: 3,
    });
    await logIn(unknown);
    await logIn(unknown);
    const first = await logIn(
      await loginBody(student.passkey, await newNonce()),
    );

    const limited = await logIn(
      await loginBody(student.passkey, await newNonce()),
    );

    expect(first.status).toBe(200);
    expect(limited.headers.get("retry-after")).toBe("60");
    await expect(answer(limited)).resolves.toEqual(
      failure(429, "rate_limited"),
    );
    expect(logs.warn).toHaveBeenCalledExactlyOnceWith(
      { retryAfter: 60 },
      "Logins limited",
    );
    const others = await loginBody(other.passkey, await newNonce(), {
      credential: 2,
    });
    expect((await logIn(others)).status).toBe(200);
  });

  it.each([
    ["a padded credential id", { credentialId: "AQ==" }],
    ["a non canonical credential id", { credentialId: "AR" }],
    ["a short nonce", { nonce: "A".repeat(42) }],
    ["no assertion", { assertion: undefined }],
  ])("invalid_body: %s", async (_name, change) => {
    await expect(
      refused(async ({ newNonce, student }) => ({
        ...(await loginBody(student.passkey, await newNonce())),
        ...change,
      })),
    ).resolves.toEqual(failure(400, "invalid_body"));
  });

  it("invalid_body: an empty one", async () => {
    await expect(refused(() => Promise.resolve({}))).resolves.toEqual(
      failure(400, "invalid_body"),
    );
  });
});

describe("GET /accounts/session", () => {
  it("extends the session and its cookie, for 30 days without use", async () => {
    const { me, session } = await setup();
    const token = await session();

    vi.setSystemTime(new Date("2027-01-19T23:59:59Z"));
    const response = await me(token);
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toEqual([cookieOf(token)]);

    vi.setSystemTime(new Date("2027-02-18T23:59:59Z"));
    expect((await me(token)).status).toBe(200);

    vi.setSystemTime(new Date("2027-03-21T00:00:00Z"));
    await expect(answer(await me(token))).resolves.toEqual(
      failure(401, "invalid_session"),
    );
  });

  it("works when the chain can't be read", async () => {
    const { me, session, chain, student } = await setup();
    const token = await session();
    const fetchAccount = vi
      .spyOn(chain, "fetchAccount")
      .mockRejectedValue(new Error("boom"));

    await expect(answer(await me(token))).resolves.toEqual(
      studentAnswer(student),
    );
    expect(fetchAccount).not.toHaveBeenCalled();
  });

  it("is 401 without a session", async () => {
    const { me } = await setup();

    for (const token of [undefined, newSecretToken().token]) {
      // oxlint-disable-next-line no-await-in-loop -- one by one
      await expect(answer(await me(token))).resolves.toEqual(
        failure(401, "invalid_session"),
      );
    }
  });

  it("is rate limited per account", async () => {
    const { me, session } = await setup({
      limits: { studentSession: { burst: 1, refillMs: 60_000 } },
    });
    const token = await session();
    await me(token);

    await expect(answer(await me(token))).resolves.toEqual(
      failure(429, "rate_limited"),
    );
  });
});

describe("DELETE /accounts/session", () => {
  it("ends only that session and clears the cookie", async () => {
    const { me, logOut, session } = await setup();
    const first = await session();
    const second = await session();

    const response = await logOut(first);

    expect(response.headers.getSetCookie()).toEqual([CLEARED]);
    await expect(answer(response)).resolves.toEqual({
      status: 200,
      body: { ok: true },
    });
    expect((await me(first)).status).toBe(401);
    expect((await me(second)).status).toBe(200);
  });

  it("answers the same without a session", async () => {
    const { logOut } = await setup();

    const response = await logOut();

    expect(response.headers.getSetCookie()).toEqual([CLEARED]);
    await expect(answer(response)).resolves.toEqual({
      status: 200,
      body: { ok: true },
    });
  });
});

describe("logs", () => {
  it("carry nothing that leads to the student", async () => {
    const { logIn, me, logOut, newNonce, chain, repository, student } =
      await setup();
    const nonce = await newNonce();
    const body = await loginBody(student.passkey, nonce);
    const secret = () =>
      new Error(
        `Key (${student.number}) ${student.wallet.config} ${EMAIL} ${body.credentialId} ${nonce}`,
      );

    vi.spyOn(chain, "fetchAccount").mockRejectedValueOnce(secret());
    await logIn(body);
    vi.spyOn(repository, "openSession").mockRejectedValueOnce(secret());
    await logIn(body);
    const again = await loginBody(student.passkey, await newNonce());
    const token = tokenOf(await logIn(again));
    await me(token);
    vi.spyOn(repository, "findSession").mockRejectedValueOnce(secret());
    await me(token);
    await logOut(token);
    // The request's line is logged after the response.
    const requestLines = () =>
      [...logs.info.mock.calls, ...logs.error.mock.calls].filter((args) =>
        /^Request (completed|failed)$/.test(String(args[1])),
      );
    await vi.waitFor(() => {
      expect(requestLines()).toHaveLength(8);
    });

    const logged = inspect(
      [logs.info, logs.warn, logs.error].map((spy) => spy.mock.calls),
      { depth: 20, maxStringLength: null, maxArrayLength: null },
    );
    expect(logged).toContain("open the session failed");
    const passkeyBytes = Uint8Array.from(student.passkey.publicKey);
    expect(token).toHaveLength(43);
    for (const value of [
      student.number,
      student.wallet.config,
      student.wallet.address,
      EMAIL,
      body.credentialId,
      body.assertion.signature,
      nonce,
      again.nonce,
      token,
      hashSecretToken(token).toHex(),
      passkeyBytes.toHex(),
      getBase58Decoder().decode(passkeyBytes),
    ]) {
      expect(logged).not.toContain(value);
    }
  });
});
