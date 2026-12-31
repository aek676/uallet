import { randomBytes } from "node:crypto";

import { afterEach, describe, expect, inject, it, vi } from "vitest";
import { z } from "zod";

import {
  deleteAccountChallenge,
  loginChallenge,
} from "@repo/accounts/passkey-challenge";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { signGuardian } from "@repo/payments/swig-wallet-creation";
import {
  createSoftwarePasskey,
  type SoftwarePasskey,
} from "@repo/payments/testing/software-passkey";
import type { PasskeyAssertion } from "@repo/payments/webauthn";

import { ENV } from "#/config/env";
import { createEmailCrypto } from "#/lib/email/crypto";
import { createEmailProofs } from "#/lib/email/proof";
import { createSmtpSender } from "#/lib/email/sender";
import { createKeypairFeePayer } from "#/lib/fee-payer";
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
import { createAccountDeletionService } from "#/routes/accounts/deletion-service";
import { createEmailCodeService } from "#/routes/accounts/email-code-service";
import { accountsRoutes } from "#/routes/accounts/index";
import { createAccountsRepository } from "#/routes/accounts/repository";
import { createStudentSessionService } from "#/routes/accounts/session-service";
import { createStudentWalletService } from "#/routes/accounts/wallet-service";
import { createMigratedTestDatabase } from "#test/database";
import { lastCodeTo } from "#test/mailpit";

const feePayer = await createKeypairFeePayer(ENV.feePayerKeypair);
const walletAddresses = createWalletAddresses(randomBytes(32));

afterEach(() => {
  vi.restoreAllMocks();
});

const encode = (bytes: ArrayLike<number>) =>
  Buffer.from(Uint8Array.from(bytes)).toString("base64url");

const assertionBody = (assertion: PasskeyAssertion) => ({
  authenticatorData: encode(assertion.authenticatorData),
  clientDataJson: encode(assertion.clientDataJson),
  signature: encode(assertion.signature),
});

const asText = (value: unknown) => z.string().parse(value);

describe("deleting the account", () => {
  it("leaves nothing of the student in any table", async () => {
    spyOnRequestLogs();
    const db = await createMigratedTestDatabase();
    const chain = createFakeSwigChain();
    const sender = createSmtpSender({
      url: inject("smtpUrl"),
      from: "uallet <no-reply@uallet.localhost>",
    });
    const repository = createAccountsRepository(db);
    const proofs = createEmailProofs(randomBytes(32));
    // The same email asks for two codes in a row.
    const limiters = createRateLimiters({
      emailCodeResend: { burst: 5, refillMs: 60_000 },
    });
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
      deletion: createAccountDeletionService({
        accounts: repository,
        walletAddresses,
        fetchAccount: chain.fetchAccount,
        token: PAYMENT_TOKEN,
      }),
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
      const [setCookie] = response.headers.getSetCookie();
      cookie = setCookie?.split(";")[0] ?? cookie;
      return {
        status: response.status,
        body: z
          .record(z.string(), z.union([z.string(), z.boolean()]))
          .parse(await response.json()),
      };
    };

    const email = `student-${randomBytes(6).toString("hex")}@inlumine.ual.es`;
    const requestCode = () =>
      call("/email-codes", { body: { email, locale: "es" } });
    /** From the email to the wallet: the email proof and its address. */
    const signUp = async (passkey: SoftwarePasskey, credentialId: Buffer) => {
      await requestCode();
      const checked = await call("/email-codes/check", {
        body: { email, code: await lastCodeTo(email) },
      });
      const proof = asText(checked.body["token"]);
      const { body: prepared } = await call("/wallet", { token: proof });
      const account = await proofs.verify(proof);
      if (account === undefined) throw new Error("No account");
      const wallet = await walletAddresses(account, 1);
      const slot = BigInt(asText(prepared["slot"]));
      const assertion = await signGuardian({
        config: wallet.config,
        feePayer: feePayer.address,
        passkey: passkey.publicKey,
        slot,
        sign: passkey.sign,
      });
      const created = await call("/wallet", {
        token: proof,
        body: {
          credentialId: credentialId.toString("base64url"),
          publicKey: encode(passkey.publicKey),
          slot: slot.toString(),
          assertion: assertionBody(assertion),
        },
      });
      expect(created.body).toEqual({ address: wallet.address });
      return { proof, account, address: wallet.address };
    };
    const newNonce = async () => {
      const { body } = await call("/challenges", { method: "POST" });
      return asText(body["nonce"]);
    };

    const passkey = createSoftwarePasskey();
    const credentialId = randomBytes(20);
    const first = await signUp(passkey, credentialId);
    // A second device, and a code still pending.
    const loginNonce = await newNonce();
    await call("/session", {
      body: {
        credentialId: credentialId.toString("base64url"),
        nonce: loginNonce,
        assertion: assertionBody(
          await passkey.sign(new Uint8Array(loginChallenge(loginNonce))),
        ),
      },
    });
    await requestCode();
    const rows = async () => ({
      accounts: (await db.selectFrom("accounts").selectAll().execute()).length,
      email_codes: (await db.selectFrom("email_codes").selectAll().execute())
        .length,
      passkeys: (await db.selectFrom("passkeys").selectAll().execute()).length,
      sessions: (await db.selectFrom("sessions").selectAll().execute()).length,
      challenges: (await db.selectFrom("challenges").selectAll().execute())
        .length,
    });
    await expect(rows()).resolves.toEqual({
      accounts: 1,
      email_codes: 1,
      passkeys: 1,
      sessions: 2,
      challenges: 0,
    });

    const nonce = await newNonce();
    const deleted = await call("/deletion", {
      body: {
        nonce,
        assertion: assertionBody(
          await passkey.sign(new Uint8Array(deleteAccountChallenge(nonce))),
        ),
      },
    });

    expect(deleted).toEqual({ status: 200, body: { ok: true } });
    expect(cookie).toBe("uallet-student=");
    await expect(rows()).resolves.toEqual({
      accounts: 0,
      email_codes: 0,
      passkeys: 0,
      sessions: 0,
      challenges: 0,
    });
    // The proof of the email, still alive, opens nothing.
    await expect(call("/wallet", { token: first.proof })).resolves.toEqual({
      status: 401,
      body: { error: "invalid_proof" },
    });

    // The same email again: another account, so another wallet.
    const again = await signUp(createSoftwarePasskey(), randomBytes(20));
    expect(again.account).not.toBe(first.account);
    expect(again.address).not.toBe(first.address);
    sender.close();
  });
});
