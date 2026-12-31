import { inspect } from "node:util";

import { getAddressEncoder, getBase58Decoder } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { loginChallenge } from "@repo/accounts/passkey-challenge";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { getSwigConfigAddress } from "@repo/payments/swig-payment";
import { signGuardian } from "@repo/payments/swig-wallet-creation";
import {
  createSoftwarePasskey,
  type SoftwarePasskey,
} from "@repo/payments/testing/software-passkey";
import { swigWalletAccount } from "@repo/payments/testing/swig-wallet-account";

import { ENV } from "#/config/env";
import { WALLETS_PER_DAY, WALLETS_PER_DAY_WARNING } from "#/config/wallets";
import { type AccountNumber, newAccountNumber } from "#/lib/account-number";
import { createEmailProofs } from "#/lib/email/proof";
import { createKeypairFeePayer } from "#/lib/fee-payer";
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
import { unusedDeletion } from "#/routes/accounts/testing/unused-wallet-deps";
import { createStudentWalletService } from "#/routes/accounts/wallet-service";

const NOW = new Date("2026-12-20T12:00:00Z");
const TODAY = "2026-12-20";
const EMAIL = "ana@inlumine.ual.es";
const KEY = new Uint8Array(32).fill(7);
const proofs = createEmailProofs(KEY);
const walletAddresses = createWalletAddresses(new Uint8Array(32).fill(9));
const feePayer = await createKeypairFeePayer(ENV.feePayerKeypair);

/** Every line: the handlers' and the requests' own. */
let logs: ReturnType<typeof spyOnLog>;

/**
 * `spyOnRequestLogs` misses the request's line, which `log` itself writes: here
 * each request's child is `log`, so the spies get everything.
 */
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

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const base64Url = (bytes: ArrayLike<number>) =>
  Buffer.from(Uint8Array.from(bytes)).toString("base64url");

async function setup({
  limits = {},
}: { limits?: Partial<Record<"studentWallet", RateLimit>> } = {}) {
  const repository = createMemoryAccountsRepository();
  const chain = createFakeSwigChain();
  const signer = { ...feePayer };
  const limiters = createRateLimiters(limits);
  const sessions = createStudentSessionService({
    accounts: repository,
    walletAddresses,
    fetchAccount: (address) => chain.fetchAccount(address),
    // Only `open` is used: no email is read.
    emailCrypto: {
      decryptEmail: () => {
        throw new Error("Not a test of logins");
      },
    },
    loginBudget: createLoginBudget(limiters),
  });
  const studentCookie = createStudentCookie({ secure: false });
  const app = accountsRoutes({
    // The email codes' routes aren't called.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- unused
    emailCodes: {} as EmailCodeService,
    wallets: createStudentWalletService({
      accounts: repository,
      walletAddresses,
      fetchAccount: (address) => chain.fetchAccount(address),
      getSlot: () => chain.getSlot(),
      getLatestBlockhash: () => chain.getLatestBlockhash(),
      feePayer: signer,
      sendAndConfirm: (transaction) => chain.sendAndConfirm(transaction),
      studentSessions: sessions,
      token: PAYMENT_TOKEN,
    }),
    sessions,
    deletion: unusedDeletion,
    studentCookie,
    studentAuth: studentAuth(studentCookie, sessions.findSession),
    emailProofAuth: emailProofAuth(proofs),
    rateLimit: rateLimit(limiters),
  });

  const newStudent = async (email = EMAIL) => {
    const { account } = await repository.findOrCreateAccount({
      number: newAccountNumber(),
      wallet_number: 1,
      email_hmac: new TextEncoder().encode(email),
      email_encrypted: new TextEncoder().encode(email),
      created_on: TODAY,
    });
    return {
      number: account.number,
      proof: (await proofs.sign(account.number)).token,
      wallet: await walletAddresses(account.number, 1),
    };
  };

  const call = (method: string, token: string | undefined, body?: unknown) => {
    const headers = new Headers();
    if (token !== undefined) headers.set("authorization", `Bearer ${token}`);
    if (body !== undefined) headers.set("content-type", "application/json");
    return app.handle(
      new Request("http://localhost/accounts/wallet", {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  };

  const prepare = (token: string | undefined) => call("GET", token);
  const create = (token: string | undefined, body: unknown) =>
    call("POST", token, body);

  const student = await newStudent();
  return {
    repository,
    chain,
    signer,
    sessions,
    newStudent,
    prepare,
    create,
    student,
  };
}

type Student = {
  number: AccountNumber;
  wallet: { config: Awaited<ReturnType<typeof getSwigConfigAddress>> };
};

/** What the app does: has the passkey sign the guardian, and sends it. */
async function bodyFor(
  { wallet }: Student,
  {
    passkey = createSoftwarePasskey(),
    slot = 10_000n,
    credential = 1,
  }: { passkey?: SoftwarePasskey; slot?: bigint; credential?: number } = {},
) {
  const assertion = await signGuardian({
    config: wallet.config,
    feePayer: feePayer.address,
    passkey: passkey.publicKey,
    slot,
    sign: passkey.sign,
  });
  return {
    credentialId: base64Url(new Uint8Array(20).fill(credential)),
    publicKey: base64Url(passkey.publicKey),
    slot: slot.toString(),
    assertion: {
      authenticatorData: base64Url(assertion.authenticatorData),
      clientDataJson: base64Url(assertion.clientDataJson),
      signature: base64Url(assertion.signature),
    },
  };
}

async function answer(response: Response) {
  return {
    status: response.status,
    body: z.record(z.string(), z.string()).parse(await response.json()),
  };
}

const failure = (status: number, error: string) => ({
  status,
  body: { error },
});

const credentials = (repository: { passkeys: Map<string, AccountNumber> }) => [
  ...repository.passkeys.keys(),
];

const credentialHex = (credential: number) =>
  new Uint8Array(20).fill(credential).toHex();

/** The session token of the answer's cookie. */
const tokenOf = (response: Response) =>
  /^uallet-student=([^;]+);/.exec(
    response.headers.get("set-cookie") ?? "",
  )?.[1] ?? "";

/** A real session of the account, with a passkey of its own. */
async function openSession(
  repository: Awaited<ReturnType<typeof setup>>["repository"],
  account: AccountNumber,
) {
  const credentialId = new Uint8Array(20).fill(9);
  const { token, hash } = newSecretToken();
  await repository.savePasskey(credentialId, account);
  await repository.openSession(
    { token_hash: hash, credential_id: credentialId, expires_on: TODAY },
    account,
  );
  return token;
}

describe("GET /accounts/wallet", () => {
  it("answers what the passkey signs with", async () => {
    const { prepare, student } = await setup();

    await expect(answer(await prepare(student.proof))).resolves.toEqual({
      status: 200,
      body: {
        config: student.wallet.config,
        feePayer: feePayer.address,
        slot: "10000",
      },
    });
  });

  it("is 409 once the wallet exists", async () => {
    const { prepare, chain, student } = await setup();
    const { config } = student.wallet;
    chain.accounts.set(
      config,
      swigWalletAccount(config, createSoftwarePasskey().publicKey),
    );

    await expect(answer(await prepare(student.proof))).resolves.toEqual(
      failure(409, "wallet_exists"),
    );
  });

  it.each(["fetchAccount", "getSlot"] as const)(
    "is 503 when %s fails",
    async (name) => {
      const { prepare, chain, student } = await setup();
      vi.spyOn(chain, name).mockRejectedValueOnce(
        new TypeError(`no ${student.wallet.config}`),
      );

      await expect(answer(await prepare(student.proof))).resolves.toEqual(
        failure(503, "rpc_unavailable"),
      );
      expect(logs.warn).toHaveBeenCalledWith(
        { operation: expect.any(String) as unknown, code: "TypeError" },
        "Couldn't read the chain",
      );
    },
  );

  it("needs an email proof of an account that exists", async () => {
    const { prepare, repository, student } = await setup();
    const session = await openSession(repository, student.number);
    const gone = await proofs.sign(newAccountNumber());

    for (const token of [undefined, "nonsense", session, gone.token]) {
      // oxlint-disable-next-line no-await-in-loop -- one by one
      await expect(answer(await prepare(token))).resolves.toEqual(
        failure(401, "invalid_proof"),
      );
    }
  });

  it("is rate limited per account", async () => {
    const { prepare, newStudent, student } = await setup({
      limits: { studentWallet: { burst: 1, refillMs: 60_000 } },
    });
    const other = await newStudent("eva@ual.es");
    await prepare(student.proof);

    const limited = await prepare(student.proof);

    expect(limited.headers.get("retry-after")).toBe("60");
    await expect(answer(limited)).resolves.toEqual(
      failure(429, "rate_limited"),
    );
    expect((await prepare(other.proof)).status).toBe(200);
  });
});

/** The answer to a request that must be refused without any cost. */
async function refused(
  body: (context: Awaited<ReturnType<typeof setup>>) => Promise<unknown>,
) {
  const context = await setup();
  const response = await answer(
    await context.create(context.student.proof, await body(context)),
  );
  expect(context.chain.sent).toEqual([]);
  expect(context.repository.walletCreations.size).toBe(0);
  expect(credentials(context.repository)).toEqual([]);
  return response;
}

const zeros = (length: number) => base64Url(new Uint8Array(length));

const changed = async (
  { student }: Awaited<ReturnType<typeof setup>>,
  change: (body: Awaited<ReturnType<typeof bodyFor>>) => object,
) => {
  const body = await bodyFor(student);
  return { ...body, ...change(body) };
};

describe("POST /accounts/wallet", () => {
  it("creates the wallet, keeps the passkey and opens a session", async () => {
    const { create, prepare, chain, repository, student } = await setup();
    await repository.savePasskey(new Uint8Array(20).fill(2), student.number);

    const response = await create(student.proof, await bodyFor(student));
    const token = tokenOf(response);

    expect(response.headers.getSetCookie()).toEqual([
      `uallet-student=${token}; Max-Age=2592000; Path=/; HttpOnly; SameSite=Strict`,
    ]);
    await expect(answer(response)).resolves.toEqual({
      status: 200,
      body: { address: student.wallet.address },
    });
    await expect(
      repository.findSession(hashSecretToken(token), "2027-01-19"),
    ).resolves.toBe(student.number);
    await expect(proofs.verify(token)).resolves.toBeUndefined();
    expect(chain.sent).toHaveLength(1);
    expect(credentials(repository)).toEqual([credentialHex(1)]);
    expect(repository.walletCreations.get(TODAY)).toBe(1);
    expect((await prepare(student.proof)).status).toBe(409);
  });

  it("takes an email proof only", async () => {
    const { create, chain, repository, student } = await setup();
    const session = await openSession(repository, student.number);
    const gone = await proofs.sign(newAccountNumber());
    const body = await bodyFor(student);

    for (const token of [undefined, session, gone.token]) {
      // oxlint-disable-next-line no-await-in-loop -- one by one
      await expect(answer(await create(token, body))).resolves.toEqual(
        failure(401, "invalid_proof"),
      );
    }
    expect(chain.sent).toEqual([]);
  });

  it("is rate limited", async () => {
    const { create, student } = await setup({
      limits: { studentWallet: { burst: 1, refillMs: 60_000 } },
    });
    await create(student.proof, {});
    const body = await bodyFor(student);
    await create(student.proof, body);

    await expect(answer(await create(student.proof, body))).resolves.toEqual(
      failure(429, "rate_limited"),
    );
  });

  describe("a cheap check that fails sends and counts nothing", () => {
    it.each([
      ["padding", () => ({ credentialId: "AQ==" })],
      ["a non canonical last character", () => ({ credentialId: "AR" })],
      ["the other alphabet", () => ({ credentialId: "a+b/" })],
      ["a credential id too long", () => ({ credentialId: "A".repeat(1366) })],
      ["an empty credential id", () => ({ credentialId: "" })],
      ["a public key too short", () => ({ publicKey: zeros(32) })],
      ["a public key too long", () => ({ publicKey: zeros(34) })],
      ["a slot that isn't decimal", () => ({ slot: "0x10" })],
      ["a slot beyond a u64", () => ({ slot: "9".repeat(20) })],
      ["no assertion", () => ({ assertion: undefined })],
    ])("invalid_body: %s", async (_name, change) => {
      await expect(
        refused((context) => changed(context, change)),
      ).resolves.toEqual(failure(400, "invalid_body"));
    });

    it.each([
      ["authenticator data too long", { authenticatorData: zeros(196) }],
      ["client data too long", { clientDataJson: zeros(1025) }],
      ["a signature too short", { signature: zeros(63) }],
      ["a signature too long", { signature: zeros(65) }],
    ])("invalid_body: %s", async (_name, field) => {
      await expect(
        refused((context) =>
          changed(context, ({ assertion }) => ({
            assertion: { ...assertion, ...field },
          })),
        ),
      ).resolves.toEqual(failure(400, "invalid_body"));
    });

    it("invalid_passkey", async () => {
      await expect(
        refused((context) =>
          changed(context, () => ({
            publicKey: base64Url(new Uint8Array(33).fill(1)),
          })),
        ),
      ).resolves.toEqual(failure(400, "invalid_passkey"));
    });

    it("invalid_signature: another passkey's", async () => {
      await expect(
        refused((context) =>
          changed(context, () => ({
            publicKey: base64Url(createSoftwarePasskey().publicKey),
          })),
        ),
      ).resolves.toEqual(failure(400, "invalid_signature"));
    });

    it("invalid_signature: the passkey's signature of a login", async () => {
      await expect(
        refused(async (context) => {
          const passkey = createSoftwarePasskey();
          const login = await passkey.sign(
            new Uint8Array(loginChallenge(newSecretToken().token)),
          );
          const body = await bodyFor(context.student, { passkey });
          return {
            ...body,
            assertion: {
              authenticatorData: base64Url(login.authenticatorData),
              clientDataJson: base64Url(login.clientDataJson),
              signature: base64Url(login.signature),
            },
          };
        }),
      ).resolves.toEqual(failure(400, "invalid_signature"));
    });

    it("invalid_signature: no fingerprint, face or PIN", async () => {
      await expect(
        refused(({ student }) =>
          bodyFor(student, {
            passkey: createSoftwarePasskey({}, { flags: 0x19 }),
          }),
        ),
      ).resolves.toEqual(failure(400, "invalid_signature"));
    });

    it.each([
      ["expired", 5_000n],
      ["not yet valid", 10_001n],
    ])("signature_expired: %s", async (_name, slot) => {
      await expect(
        refused(({ student }) => bodyFor(student, { slot })),
      ).resolves.toEqual(failure(400, "signature_expired"));
    });

    it.each(["fetchAccount", "getSlot", "getLatestBlockhash"] as const)(
      "rpc_unavailable: %s",
      async (name) => {
        await expect(
          refused((context) => {
            vi.spyOn(context.chain, name).mockRejectedValueOnce(
              new Error("boom"),
            );
            return bodyFor(context.student);
          }),
        ).resolves.toEqual(failure(503, "rpc_unavailable"));
      },
    );
  });

  it("refuses another account's passkey before sending", async () => {
    const { create, chain, repository, newStudent, student } = await setup();
    const other = await newStudent("eva@ual.es");
    await repository.savePasskey(new Uint8Array(20).fill(1), other.number);

    await expect(
      answer(await create(student.proof, await bodyFor(student))),
    ).resolves.toEqual(failure(409, "passkey_in_use"));
    expect(chain.sent).toEqual([]);
    expect(repository.walletCreations.size).toBe(0);
  });

  it("opens no session if the passkey's row is gone", async () => {
    const { create, repository, student } = await setup();
    vi.spyOn(repository, "openSession").mockResolvedValueOnce(false);

    const response = await create(student.proof, await bodyFor(student));

    expect(response.headers.getSetCookie()).toEqual([]);
    await expect(answer(response)).resolves.toEqual(
      failure(409, "wallet_exists"),
    );
  });

  it("is 503 when the fee payer can't sign", async () => {
    const { create, chain, signer, student } = await setup();
    vi.spyOn(signer, "signTransactions").mockRejectedValueOnce(
      new Error("boom"),
    );
    const body = await bodyFor(student);

    await expect(answer(await create(student.proof, body))).resolves.toEqual(
      failure(503, "sponsor_unavailable"),
    );
    expect(chain.sent).toEqual([]);
    expect((await create(student.proof, body)).status).toBe(200);
  });

  it("warns once at 80% of the day's cap, and stops at it", async () => {
    const { create, chain, repository, newStudent, student } = await setup();
    repository.walletCreations.set(TODAY, WALLETS_PER_DAY_WARNING - 2);
    for (const email of ["a@ual.es", "b@ual.es", "c@ual.es"]) {
      // oxlint-disable-next-line no-await-in-loop -- one by one
      const next = await newStudent(email);
      // oxlint-disable-next-line no-await-in-loop -- one by one
      const body = await bodyFor(next, { credential: email.charCodeAt(0) });
      // oxlint-disable-next-line no-await-in-loop -- one by one
      expect((await create(next.proof, body)).status).toBe(200);
    }
    const nearLimit = logs.warn.mock.calls.filter(
      ([, message]) => message === "Near the daily wallet limit",
    );
    expect(nearLimit).toEqual([
      [{ count: WALLETS_PER_DAY_WARNING }, "Near the daily wallet limit"],
    ]);

    repository.walletCreations.set(TODAY, WALLETS_PER_DAY);
    const response = await create(student.proof, await bodyFor(student));

    expect(response.headers.get("retry-after")).toBe(String(12 * 3600));
    await expect(answer(response)).resolves.toEqual(
      failure(429, "daily_limit_reached"),
    );
    expect(chain.sent).toHaveLength(3);
    expect(logs.warn).toHaveBeenCalledWith(
      { retryAfter: 12 * 3600 },
      "Daily wallet limit reached",
    );
  });

  describe("repeating the request", () => {
    it.each(["confirm", "lose"] as const)(
      "opens a session if the wallet landed (%s)",
      async (behaviour) => {
        const { create, chain, repository, student } = await setup();
        chain.behaviours.push(behaviour);
        const body = await bodyFor(student);
        // `lose` is found on the second read of the account.
        expect((await create(student.proof, body)).status).toBe(200);

        const again = await answer(await create(student.proof, body));

        expect(again.body["address"]).toBe(student.wallet.address);
        expect(chain.sent).toHaveLength(1);
        expect(credentials(repository)).toEqual([credentialHex(1)]);
        expect(repository.walletCreations.get(TODAY)).toBe(1);
      },
    );

    it("opens a session after not_confirmed that had landed", async () => {
      const { create, chain, student } = await setup();
      chain.behaviours.push("lose");
      const body = await bodyFor(student);
      // The second read fails, so the API can't know.
      const fetchAccount = chain.fetchAccount.bind(chain);
      vi.spyOn(chain, "fetchAccount")
        .mockImplementationOnce(fetchAccount)
        .mockImplementationOnce(() => Promise.reject(new Error("boom")));

      await expect(answer(await create(student.proof, body))).resolves.toEqual(
        failure(503, "not_confirmed"),
      );
      expect((await create(student.proof, body)).status).toBe(200);
      expect(chain.sent).toHaveLength(1);
    });

    it.each(["drop", "reject"] as const)(
      "sends again after not_confirmed (%s)",
      async (behaviour) => {
        const { create, chain, repository, student } = await setup();
        chain.behaviours.push(behaviour);
        const body = await bodyFor(student);

        await expect(
          answer(await create(student.proof, body)),
        ).resolves.toEqual(failure(503, "not_confirmed"));
        expect(credentials(repository)).toEqual([credentialHex(1)]);

        expect((await create(student.proof, body)).status).toBe(200);
        expect(chain.sent).toHaveLength(2);
      },
    );

    it.each([
      ["confirm", 409, "wallet_exists"],
      ["drop", 400, "signature_expired"],
    ] as const)(
      "is refused after the signature expired (%s)",
      async (behaviour, status, error) => {
        const { create, chain, student } = await setup();
        chain.behaviours.push(behaviour);
        const body = await bodyFor(student);
        await create(student.proof, body);
        chain.advance(2_000n);

        await expect(
          answer(await create(student.proof, body)),
        ).resolves.toEqual(failure(status, error));
      },
    );

    it("never opens a session for another passkey", async () => {
      const { create, repository, student } = await setup();
      await create(student.proof, await bodyFor(student));

      const other = await bodyFor(student, { credential: 2 });
      await expect(answer(await create(student.proof, other))).resolves.toEqual(
        failure(409, "wallet_exists"),
      );
      expect(credentials(repository)).toEqual([credentialHex(1)]);
    });

    it("never swaps the credential in a replay of the signature", async () => {
      const { create, repository, student } = await setup();
      const body = await bodyFor(student);
      await create(student.proof, body);

      const planted = {
        ...body,
        credentialId: base64Url(new Uint8Array(20).fill(2)),
      };
      await expect(
        answer(await create(student.proof, planted)),
      ).resolves.toEqual(failure(409, "wallet_exists"));
      expect(credentials(repository)).toEqual([credentialHex(1)]);
    });

    it("never opens a session for a wallet without the guardian", async () => {
      const { create, chain, student } = await setup();
      const passkey = createSoftwarePasskey();
      const { config } = student.wallet;
      chain.accounts.set(
        config,
        swigWalletAccount(config, passkey.publicKey, { guarded: false }),
      );

      await expect(
        answer(
          await create(student.proof, await bodyFor(student, { passkey })),
        ),
      ).resolves.toEqual(failure(409, "wallet_exists"));
    });
  });

  it("ends with one wallet and its credential for two at once", async () => {
    const { create, chain, repository, student } = await setup();
    const bodies = [
      await bodyFor(student, { credential: 1 }),
      await bodyFor(student, { credential: 2 }),
    ];

    const answers = await Promise.all(
      bodies.map(async (body) => answer(await create(student.proof, body))),
    );

    expect(
      answers.map(({ status }) => status).toSorted((a, b) => a - b),
    ).toEqual([200, 409]);
    expect(chain.accounts.size).toBe(1);
    // The second waited: neither sent nor counted.
    expect(chain.sent).toHaveLength(1);
    expect(repository.walletCreations.get(TODAY)).toBe(1);
    const winner = answers.findIndex(({ status }) => status === 200) + 1;
    expect(credentials(repository)).toEqual([credentialHex(winner)]);
  });

  it("sends once for the same request twice at once", async () => {
    const { create, chain, repository, student } = await setup();
    const body = await bodyFor(student);

    const responses = await Promise.all([
      create(student.proof, body),
      create(student.proof, body),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(chain.sent).toHaveLength(1);
    expect(repository.walletCreations.get(TODAY)).toBe(1);
  });

  it("goes on with the second when the first one fails", async () => {
    const { create, chain, student } = await setup();
    vi.spyOn(chain, "sendAndConfirm").mockRejectedValueOnce(new Error("boom"));
    const body = await bodyFor(student);

    const responses = await Promise.all([
      create(student.proof, body),
      create(student.proof, body),
    ]);

    expect(
      responses.map(({ status }) => status).toSorted((a, b) => a - b),
    ).toEqual([200, 500]);
  });

  it("doesn't make other accounts wait", async () => {
    const { create, chain, newStudent, student } = await setup();
    const other = await newStudent("eva@ual.es");
    const { promise, resolve } = Promise.withResolvers<{ ok: true }>();
    const send = vi
      .spyOn(chain, "sendAndConfirm")
      .mockImplementationOnce(() => promise);
    const waiting = create(student.proof, await bodyFor(student));
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledOnce();
    });

    const body = await bodyFor(other, { credential: 2 });
    expect((await create(other.proof, body)).status).toBe(200);

    resolve({ ok: true });
    expect((await waiting).status).toBe(200);
  });

  describe("interrupted, then repeated", () => {
    type Context = Awaited<ReturnType<typeof setup>>;

    /** As pg's and the RPC's errors, which name accounts and addresses. */
    const secretOf = ({ student }: Context) =>
      new Error(`Key (${student.number}) ${student.wallet.config}`);

    it.each<[string, (context: Context) => void]>([
      [
        "reading the account",
        (c) =>
          vi
            .spyOn(c.repository, "findAccount")
            .mockRejectedValueOnce(secretOf(c)),
      ],
      [
        "saving the passkey",
        (c) =>
          vi
            .spyOn(c.repository, "savePasskey")
            .mockRejectedValueOnce(secretOf(c)),
      ],
      [
        "counting",
        (c) =>
          vi
            .spyOn(c.repository, "countWalletCreation")
            .mockRejectedValueOnce(secretOf(c)),
      ],
      [
        "sending",
        (c) =>
          vi
            .spyOn(c.chain, "sendAndConfirm")
            .mockRejectedValueOnce(secretOf(c)),
      ],
      [
        "opening the session",
        (c) =>
          vi
            .spyOn(c.repository, "openSession")
            .mockRejectedValueOnce(secretOf(c)),
      ],
    ])("%s", async (_name, interrupt) => {
      const context = await setup();
      const { create, chain, repository, student } = context;
      interrupt(context);
      const body = await bodyFor(student);

      const first = await create(student.proof, body);

      expect(first.status).toBe(500);
      expect(await first.text()).not.toContain(student.number);
      expect((await create(student.proof, body)).status).toBe(200);
      expect(chain.accounts.size).toBe(1);
      expect(credentials(repository)).toEqual([credentialHex(1)]);
    });
  });

  it("logs nothing that leads to the student", async () => {
    const { create, prepare, chain, repository, student } = await setup();
    const passkey = createSoftwarePasskey();
    const body = await bodyFor(student, { passkey });
    const secret = () =>
      new Error(
        `duplicate key (${student.number}) ${student.wallet.config} ${EMAIL} ${body.credentialId} ${body.publicKey}`,
      );

    await prepare(student.proof);
    vi.spyOn(chain, "getSlot").mockRejectedValueOnce(secret());
    await create(student.proof, body);
    vi.spyOn(repository, "savePasskey").mockRejectedValueOnce(secret());
    await create(student.proof, body);
    chain.behaviours.push("drop");
    await create(student.proof, body);
    await create(student.proof, body);
    await create(student.proof, await bodyFor(student, { credential: 2 }));
    await prepare(student.proof);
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
    expect(logged).toContain("save the passkey failed");
    const passkeyBytes = Uint8Array.from(passkey.publicKey);
    for (const value of [
      student.number,
      student.wallet.config,
      student.wallet.address,
      body.credentialId,
      body.publicKey,
      passkeyBytes.toHex(),
      getBase58Decoder().decode(passkeyBytes),
      getBase58Decoder().decode(
        getAddressEncoder().encode(student.wallet.config),
      ),
      EMAIL,
      student.proof,
    ]) {
      expect(logged).not.toContain(value);
    }
    const [signature] = Object.values(chain.sent[0]?.signatures ?? {});
    expect(logged).not.toContain(
      getBase58Decoder().decode(signature ?? new Uint8Array()),
    );
  });
});
