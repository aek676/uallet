import { setImmediate } from "node:timers/promises";
import { inspect } from "node:util";

import {
  type Address,
  address,
  getAddressEncoder,
  getU64Encoder,
  lamports,
} from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  deleteAccountChallenge,
  loginChallenge,
} from "@repo/accounts/passkey-challenge";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import {
  createSoftwarePasskey,
  type SoftwarePasskey,
} from "@repo/payments/testing/software-passkey";
import { swigWalletAccount } from "@repo/payments/testing/swig-wallet-account";
import { getAssociatedTokenAddress } from "@repo/payments/token-account";
import type { PasskeyAssertion } from "@repo/payments/webauthn";

import { newAccountNumber } from "#/lib/account-number";
import { createEmailCrypto } from "#/lib/email/crypto";
import { createEmailProofs } from "#/lib/email/proof";
import { log } from "#/lib/logger";
import type { RateLimit } from "#/lib/rate-limit";
import { createFakeSwigChain } from "#/lib/testing/fake-swig-chain";
import { createWalletAddresses } from "#/lib/wallet-address";
import { emailProofAuth } from "#/plugins/email-proof-auth";
import {
  createLoginBudget,
  createRateLimiters,
  rateLimit,
} from "#/plugins/rate-limit";
import { createStudentCookie, studentAuth } from "#/plugins/student-auth";
import { createAccountDeletionService } from "#/routes/accounts/deletion-service";
import type { EmailCodeService } from "#/routes/accounts/email-code-service";
import { accountsRoutes } from "#/routes/accounts/index";
import { createStudentSessionService } from "#/routes/accounts/session-service";
import { createMemoryAccountsRepository } from "#/routes/accounts/testing/memory-repository";
import { unusedWallets } from "#/routes/accounts/testing/unused-wallet-deps";

const NOW = new Date("2026-12-20T12:00:00Z");
const EMAIL = "ana@inlumine.ual.es";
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

/** What the app sends to delete the account with `passkey` and `nonce`. */
async function deletionBody(passkey: SoftwarePasskey, nonce: string) {
  const assertion = await passkey.sign(
    new Uint8Array(deleteAccountChallenge(nonce)),
  );
  return { nonce, assertion: assertionBody(assertion) };
}

function tokenAccount(
  ata: Address,
  owner: Address,
  amount: bigint,
  programAddress: Address = PAYMENT_TOKEN.programAddress,
) {
  const data = new Uint8Array(165);
  data.set(getAddressEncoder().encode(PAYMENT_TOKEN.mint), 0);
  data.set(getAddressEncoder().encode(owner), 32);
  data.set(getU64Encoder().encode(amount), 64);
  return {
    exists: true as const,
    address: ata,
    programAddress,
    data,
    executable: false,
    lamports: lamports(1n),
    space: 165n,
  };
}

async function setup({
  limits = {},
}: {
  limits?: Partial<Record<"accountDeletion", RateLimit>>;
} = {}) {
  const repository = createMemoryAccountsRepository();
  const chain = createFakeSwigChain();
  const limiters = createRateLimiters(limits);
  const fetchAccount = (account: Address) => chain.fetchAccount(account);
  const sessions = createStudentSessionService({
    accounts: repository,
    walletAddresses,
    fetchAccount,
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
    deletion: createAccountDeletionService({
      accounts: repository,
      walletAddresses,
      fetchAccount,
      token: PAYMENT_TOKEN,
    }),
    studentCookie,
    studentAuth: studentAuth(studentCookie, sessions.findSession),
    emailProofAuth: emailProofAuth(
      createEmailProofs(new Uint8Array(32).fill(7)),
    ),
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
    const credentialId = new Uint8Array(20).fill(credential);
    await repository.savePasskey(credentialId, account.number);
    if (created) {
      chain.accounts.set(
        wallet.config,
        swigWalletAccount(wallet.config, passkey.publicKey),
      );
    }
    /** A device's session. */
    const session = async () => {
      const token = await sessions.open(account.number, credentialId);
      if (token === undefined) throw new Error("No session");
      return token;
    };
    const ata = await getAssociatedTokenAddress(wallet.address, PAYMENT_TOKEN);
    return {
      number: account.number,
      email,
      emailHmac,
      wallet,
      passkey,
      credentialId,
      ata,
      session,
    };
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
  const student = await newStudent();
  const token = await student.session();

  const remove = (body: unknown, cookie: string | undefined = token) =>
    send("POST", "/deletion", {
      body,
      token: cookie,
    });
  /** The student's deletion, signed with a new nonce. */
  const signed = async (passkey = student.passkey) =>
    deletionBody(passkey, await newNonce());
  const holds = (amount: bigint, programAddress?: Address) => {
    chain.accounts.set(
      student.ata,
      tokenAccount(student.ata, student.wallet.address, amount, programAddress),
    );
  };

  return {
    repository,
    chain,
    newStudent,
    send,
    newNonce,
    student,
    token,
    remove,
    signed,
    holds,
  };
}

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

const DELETED = { status: 200, body: { ok: true } };

/** A deletion that must be refused, leaving the account and its session. */
async function refused(
  body: (context: Awaited<ReturnType<typeof setup>>) => Promise<unknown>,
) {
  const context = await setup();
  const response = await context.remove(await body(context));
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(context.repository.accounts.size).toBe(1);
  expect(context.repository.sessions.size).toBe(1);
  return answer(response);
}

describe("POST /accounts/deletion", () => {
  it("deletes the account, its passkey and code, and clears the cookie", async () => {
    const { remove, signed, repository, student } = await setup();
    await repository.saveCode({
      email_hmac: student.emailHmac,
      code_hash: new Uint8Array(32).fill(3),
      expires_at: new Date("2026-12-20T12:10:00Z"),
    });

    const response = await remove(await signed());

    expect(response.headers.getSetCookie()).toEqual([CLEARED]);
    await expect(answer(response)).resolves.toEqual(DELETED);
    expect(repository.accounts.size).toBe(0);
    expect(repository.passkeys.size).toBe(0);
    expect(repository.sessions.size).toBe(0);
    expect(repository.codes.size).toBe(0);
    expect(repository.challenges.size).toBe(0);
  });

  it("ends the sessions of every device, and nobody else's", async () => {
    const { send, remove, signed, newStudent, student, token } = await setup();
    const second = await student.session();
    const other = await newStudent({ email: "eva@ual.es", credential: 2 });
    const others = await other.session();

    await remove(await signed());

    const status = async (cookie: string) =>
      (await send("GET", "/session", { token: cookie })).status;
    await expect(status(token)).resolves.toBe(401);
    await expect(status(second)).resolves.toBe(401);
    await expect(status(others)).resolves.toBe(200);
  });

  it("is 401 without a session", async () => {
    const { send, signed, repository } = await setup();

    const response = await send("POST", "/deletion", {
      body: await signed(),
    });

    await expect(answer(response)).resolves.toEqual(
      failure(401, "invalid_session"),
    );
    expect(repository.accounts.size).toBe(1);
  });

  it("is 401 if the account goes while deleting", async () => {
    await expect(
      refused(async ({ repository, signed }) => {
        vi.spyOn(repository, "findAccount").mockResolvedValueOnce(undefined);
        return signed();
      }),
    ).resolves.toEqual(failure(401, "invalid_session"));
  });

  it.each([
    ["a short nonce", { nonce: "A".repeat(42) }],
    ["no assertion", { assertion: undefined }],
    [
      "a non canonical signature",
      {
        assertion: {
          authenticatorData: "AQ",
          clientDataJson: "AQ",
          signature: `${"A".repeat(85)}B`,
        },
      },
    ],
  ])("invalid_body: %s", async (_name, change) => {
    await expect(
      refused(async ({ signed }) => ({ ...(await signed()), ...change })),
    ).resolves.toEqual(failure(400, "invalid_body"));
  });

  it("challenge_expired: one it never gave, before anything else", async () => {
    await expect(
      refused(async ({ holds, student }) => {
        holds(1n);
        return deletionBody(student.passkey, "A".repeat(43));
      }),
    ).resolves.toEqual(failure(400, "challenge_expired"));
  });

  it("challenge_expired: an expired one", async () => {
    await expect(
      refused(async ({ signed }) => {
        const body = await signed();
        vi.setSystemTime(new Date(NOW.getTime() + 5 * 60_000));
        return body;
      }),
    ).resolves.toEqual(failure(400, "challenge_expired"));
  });

  it("invalid_signature: another student's passkey", async () => {
    await expect(
      refused(async ({ chain, newNonce }) => {
        const other = createSoftwarePasskey();
        const { config } = await walletAddresses(newAccountNumber(), 1);
        chain.accounts.set(config, swigWalletAccount(config, other.publicKey));
        return deletionBody(other, await newNonce());
      }),
    ).resolves.toEqual(failure(400, "invalid_signature"));
  });

  it("invalid_signature: a login's", async () => {
    await expect(
      refused(async ({ newNonce, student }) => {
        const nonce = await newNonce();
        const assertion = await student.passkey.sign(
          new Uint8Array(loginChallenge(nonce)),
        );
        return { nonce, assertion: assertionBody(assertion) };
      }),
    ).resolves.toEqual(failure(400, "invalid_signature"));
  });

  it("never logs in with a deletion's signature", async () => {
    const { send, signed, student, repository } = await setup();
    const body = await signed();

    const response = await send("POST", "/session", {
      body: { ...body, credentialId: base64Url(student.credentialId) },
    });

    await expect(answer(response)).resolves.toEqual(
      failure(400, "invalid_signature"),
    );
    expect(repository.sessions.size).toBe(1);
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
        return deletionBody(passkey, await newNonce());
      }),
    ).resolves.toEqual(failure(400, "invalid_signature"));
  });

  it("is 409 without a wallet", async () => {
    await expect(
      refused(async ({ chain, signed, student }) => {
        chain.accounts.delete(student.wallet.config);
        return signed();
      }),
    ).resolves.toEqual(failure(409, "no_wallet"));
  });

  it.each([1n, 2n ** 64n - 1n])(
    "is 409 with a balance of %s base units",
    async (amount) => {
      await expect(
        refused(async ({ holds, signed }) => {
          holds(amount);
          return signed();
        }),
      ).resolves.toEqual(failure(409, "balance_not_zero"));
    },
  );

  it("takes the same body once the balance is zero", async () => {
    const { remove, signed, holds } = await setup();
    holds(5n);
    const body = await signed();
    await remove(body);
    holds(0n);

    await expect(answer(await remove(body))).resolves.toEqual(DELETED);
  });

  it("checks the signature before reading the balance", async () => {
    const { remove, signed, chain, student } = await setup();
    const fetchAccount = vi.spyOn(chain, "fetchAccount");

    await remove(await signed(createSoftwarePasskey()));

    expect(fetchAccount.mock.calls).toEqual([[student.wallet.config]]);
  });

  it.each(["wallet", "balance"])(
    "is 503 when the %s can't be read, and takes the same body later",
    async (read) => {
      const { remove, signed, chain, repository } = await setup();
      const body = await signed();
      const fetchAccount = chain.fetchAccount.bind(chain);
      const spy = vi.spyOn(chain, "fetchAccount");
      if (read === "balance") spy.mockImplementationOnce(fetchAccount);
      spy.mockRejectedValueOnce(new TypeError("no RPC"));

      await expect(answer(await remove(body))).resolves.toEqual(
        failure(503, "rpc_unavailable"),
      );
      expect(logs.warn).toHaveBeenCalledWith(
        { operation: `read the ${read}`, code: "TypeError" },
        "Couldn't read the chain",
      );
      expect(repository.accounts.size).toBe(1);
      await expect(answer(await remove(body))).resolves.toEqual(DELETED);
    },
  );

  it("never deletes with a token account it can't make sense of", async () => {
    await expect(
      refused(async ({ holds, signed }) => {
        // Zero, but owned by another program.
        holds(0n, address("11111111111111111111111111111111"));
        return signed();
      }),
    ).resolves.toEqual(failure(500, "internal_error"));
  });

  it("deletes once for two requests at once with a challenge", async () => {
    const { remove, signed } = await setup();
    const body = await signed();

    const responses = await Promise.all([remove(body), remove(body)]);

    expect(
      responses.map(({ status }) => status).toSorted((a, b) => a - b),
    ).toEqual([200, 400]);
  });

  it("is 401 for the second of two at once with two challenges", async () => {
    const { remove, signed } = await setup();
    const bodies = [await signed(), await signed()];

    const responses = await Promise.all(bodies.map((body) => remove(body)));

    expect(
      responses.map(({ status }) => status).toSorted((a, b) => a - b),
    ).toEqual([200, 401]);
  });

  it("is rate limited per account", async () => {
    const { remove, signed, holds, newStudent, newNonce } = await setup({
      limits: { accountDeletion: { burst: 1, refillMs: 60_000 } },
    });
    holds(1n);
    await remove(await signed());

    const limited = await remove(await signed());

    expect(limited.headers.get("retry-after")).toBe("60");
    await expect(answer(limited)).resolves.toEqual(
      failure(429, "rate_limited"),
    );
    const other = await newStudent({ email: "eva@ual.es", credential: 2 });
    const others = await remove(
      await deletionBody(other.passkey, await newNonce()),
      await other.session(),
    );
    expect(others.status).toBe(200);
  });

  it("logs nothing that leads to the student", async () => {
    const { remove, signed, chain, repository, student, token } = await setup();
    const body = await signed();
    const secret = () =>
      new Error(
        `Key (${student.number}) ${student.wallet.config} ${EMAIL} ${body.nonce}`,
      );

    vi.spyOn(chain, "fetchAccount").mockRejectedValueOnce(secret());
    await remove(body);
    vi.spyOn(repository, "deleteAccount").mockRejectedValueOnce(secret());
    await remove(body);
    await remove(await signed());
    // The request's line is logged after the response: the nonces' too.
    const requestLines = () =>
      [...logs.info.mock.calls, ...logs.error.mock.calls].filter((args) =>
        /^Request (completed|failed)$/.test(String(args[1])),
      );
    await vi.waitFor(() => {
      expect(requestLines()).toHaveLength(5);
    });

    expect(logs.info).toHaveBeenCalledWith("Account deleted");
    const logged = inspect(
      [logs.info, logs.warn, logs.error].map((spy) => spy.mock.calls),
      { depth: 20, maxStringLength: null, maxArrayLength: null },
    );
    expect(logged).toContain("delete the account failed");
    for (const value of [
      student.number,
      student.wallet.config,
      student.wallet.address,
      student.ata,
      EMAIL,
      body.nonce,
      body.assertion.signature,
      token,
    ]) {
      expect(logged).not.toContain(value);
    }
  });
});
