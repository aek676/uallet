import { randomBytes } from "node:crypto";

import { getAddressEncoder, getBase58Decoder } from "@solana/kit";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from "vitest";
import { z } from "zod";

import { loginChallenge } from "@repo/accounts/passkey-challenge";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { signGuardian } from "@repo/payments/swig-wallet-creation";
import { createSoftwarePasskey } from "@repo/payments/testing/software-passkey";

import { ENV } from "#/config/env";
import type { Db } from "#/lib/db/index";
import { createEmailCrypto } from "#/lib/email/crypto";
import { createEmailProofs } from "#/lib/email/proof";
import { createSmtpSender } from "#/lib/email/sender";
import { createKeypairFeePayer } from "#/lib/fee-payer";
import { hashSecretToken } from "#/lib/secret-token";
import { createFakeSwigChain } from "#/lib/testing/fake-swig-chain";
import { spyOnRequestLogs } from "#/lib/testing/log-spy";
import { createWalletAddresses } from "#/lib/wallet-address";
import { emailProofAuth } from "#/plugins/email-proof-auth";
import {
  createEmailCodeBudget,
  createEmailCodeCheckBudget,
  createLoginBudget,
  createRateLimiters,
  rateLimit,
} from "#/plugins/rate-limit";
import { createStudentCookie, studentAuth } from "#/plugins/student-auth";
import { createEmailCodeService } from "#/routes/accounts/email-code-service";
import { accountsRoutes } from "#/routes/accounts/index";
import { createAccountsRepository } from "#/routes/accounts/repository";
import { createStudentSessionService } from "#/routes/accounts/session-service";
import { unusedDeletion } from "#/routes/accounts/testing/unused-wallet-deps";
import { createStudentWalletService } from "#/routes/accounts/wallet-service";
import { createMigratedTestDatabase } from "#test/database";
import { lastCodeTo } from "#test/mailpit";

const feePayer = await createKeypairFeePayer(ENV.feePayerKeypair);
const walletAddresses = createWalletAddresses(randomBytes(32));

let db: Db;

beforeEach(async () => {
  db = await createMigratedTestDatabase();
  spyOnRequestLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Every value of every table: bytes as Latin-1, the rest as text. */
async function everythingStored(): Promise<string> {
  const tables = await db.introspection.getTables();
  const rows = await Promise.all(
    tables.map(({ name }) =>
      db
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- every table
        .selectFrom(name as "accounts")
        .selectAll()
        .execute(),
    ),
  );
  return rows
    .flat()
    .flatMap((row): unknown[] => Object.values(row))
    .map((value: unknown) =>
      value instanceof Uint8Array
        ? Buffer.from(value).toString("latin1")
        : String(value),
    )
    .join("\n");
}

const encode = (bytes: ArrayLike<number>) =>
  Buffer.from(Uint8Array.from(bytes)).toString("base64url");

/** How a key or an address could have been written down. */
function encodings(bytes: Uint8Array): string[] {
  const buffer = Buffer.from(bytes);
  return [
    buffer.toString("latin1"),
    buffer.toString("hex"),
    buffer.toString("base64").replaceAll("=", ""),
    buffer.toString("base64url"),
    getBase58Decoder().decode(bytes),
  ];
}

const asText = (value: unknown) => z.string().parse(value);

describe("from the email to the wallet", () => {
  it("opens sessions and stores no token, nonce, address or key", async () => {
    const chain = createFakeSwigChain();
    const sender = createSmtpSender({
      url: inject("smtpUrl"),
      from: "uallet <no-reply@uallet.localhost>",
    });
    const repository = createAccountsRepository(db);
    const key = randomBytes(32);
    const proofs = createEmailProofs(key);
    const limiters = createRateLimiters();
    const emailCrypto = createEmailCrypto({
      encryptionKey: randomBytes(32),
      lookupKey: randomBytes(32),
    });
    const sessions = createStudentSessionService({
      accounts: repository,
      walletAddresses,
      fetchAccount: chain.fetchAccount,
      emailCrypto,
      loginBudget: createLoginBudget(limiters),
    });
    const studentCookie = createStudentCookie({ secure: false });
    const app = accountsRoutes({
      emailCodes: createEmailCodeService({
        accounts: repository,
        emailCrypto,
        emailSender: sender,
        emailProofs: proofs,
        codeBudget: createEmailCodeBudget(limiters),
        checkBudget: createEmailCodeCheckBudget(limiters),
      }),
      wallets: createStudentWalletService({
        accounts: repository,
        walletAddresses,
        fetchAccount: chain.fetchAccount,
        getSlot: chain.getSlot,
        getLatestBlockhash: chain.getLatestBlockhash,
        feePayer,
        sendAndConfirm: chain.sendAndConfirm,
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
    /** The session cookie, as the browser keeps it. */
    let cookie = "";
    const call = async (
      path: string,
      {
        token,
        body,
        method = body === undefined ? "GET" : "POST",
      }: { token?: string; body?: unknown; method?: string } = {},
    ) => {
      const headers = new Headers({ cookie });
      if (token !== undefined) headers.set("authorization", `Bearer ${token}`);
      if (body !== undefined) headers.set("content-type", "application/json");
      const response = await app.handle(
        new Request(`http://localhost/accounts${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      expect(response.status).toBe(200);
      const [setCookie] = response.headers.getSetCookie();
      cookie = setCookie?.split(";")[0] ?? cookie;
      return z
        .record(z.string(), z.union([z.string(), z.boolean()]))
        .parse(await response.json());
    };
    const sessionToken = () => cookie.replace("uallet-student=", "");

    const email = `student-${randomBytes(6).toString("hex")}@inlumine.ual.es`;
    await call("/email-codes", { body: { email, locale: "es" } });
    const checked = await call("/email-codes/check", {
      body: { email, code: await lastCodeTo(email) },
    });
    const proof = asText(checked["token"]);
    const prepared = await call("/wallet", { token: proof });
    const passkey = createSoftwarePasskey();
    const account = await proofs.verify(proof);
    if (account === undefined) throw new Error("No account");
    const wallet = await walletAddresses(account, 1);
    expect(prepared["config"]).toBe(wallet.config);
    const slot = BigInt(asText(prepared["slot"]));
    const assertion = await signGuardian({
      config: wallet.config,
      feePayer: feePayer.address,
      passkey: passkey.publicKey,
      slot,
      sign: passkey.sign,
    });
    const credentialId = randomBytes(20);
    const created = await call("/wallet", {
      token: proof,
      body: {
        credentialId: credentialId.toString("base64url"),
        publicKey: encode(passkey.publicKey),
        slot: slot.toString(),
        assertion: {
          authenticatorData: encode(assertion.authenticatorData),
          clientDataJson: encode(assertion.clientDataJson),
          signature: encode(assertion.signature),
        },
      },
    });

    expect(created).toEqual({ address: wallet.address });
    const signUpToken = sessionToken();
    const find = (token: string) =>
      repository.findSession(
        hashSecretToken(token),
        new Date().toISOString().slice(0, 10),
      );
    await expect(find(signUpToken)).resolves.toBe(account);

    await call("/session", { method: "DELETE" });
    await expect(find(signUpToken)).resolves.toBeUndefined();

    const challenge = await call("/challenges", { method: "POST" });
    const nonce = asText(challenge["nonce"]);
    // While the challenge's row is there.
    const storedBefore = await everythingStored();
    const answer = await passkey.sign(new Uint8Array(loginChallenge(nonce)));
    const loggedIn = await call("/session", {
      body: {
        credentialId: credentialId.toString("base64url"),
        nonce,
        assertion: {
          authenticatorData: encode(answer.authenticatorData),
          clientDataJson: encode(answer.clientDataJson),
          signature: encode(answer.signature),
        },
      },
    });
    expect(loggedIn).toEqual({ address: wallet.address, email });
    const loginToken = sessionToken();
    await expect(find(loginToken)).resolves.toBe(account);
    await expect(call("/session")).resolves.toEqual({
      address: wallet.address,
      email,
    });

    const stored = `${storedBefore}\n${await everythingStored()}`;
    // What should be there, is: the search below isn't looking in nothing.
    expect(stored).toContain(account);
    expect(stored).toContain(credentialId.toString("latin1"));
    const addresses = getAddressEncoder();
    for (const bytes of [
      new Uint8Array(addresses.encode(wallet.address)),
      new Uint8Array(addresses.encode(wallet.config)),
      new Uint8Array(wallet.id),
      Uint8Array.from(passkey.publicKey),
      new Uint8Array(Buffer.from(signUpToken, "base64url")),
      new Uint8Array(Buffer.from(loginToken, "base64url")),
      new Uint8Array(Buffer.from(nonce, "base64url")),
    ]) {
      for (const text of encodings(bytes)) {
        expect(stored).not.toContain(text);
      }
    }
    for (const secret of [signUpToken, loginToken, nonce]) {
      expect(secret).toHaveLength(43);
      expect(stored).not.toContain(secret);
    }
    sender.close();
  });
});
