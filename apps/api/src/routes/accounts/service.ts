import { randomInt } from "node:crypto";

import { EMAIL_CODE_LENGTH } from "@repo/accounts/email-code";
import { studentEmailSchema } from "@repo/accounts/student-email";
import type { Locale } from "@repo/i18n/locales";

import { newAccountNumber } from "#/lib/account-number";
import { codeEmail } from "#/lib/email/code-email";
import { type EmailCrypto, sameHash } from "#/lib/email/crypto";
import type { EmailProof, EmailProofs } from "#/lib/email/proof";
import { EmailNotSent, type EmailSender } from "#/lib/email/sender";
import type { Budget, EmailBudget } from "#/plugins/rate-limit";
import type { AccountsRepository } from "#/routes/accounts/repository";

export const EMAIL_CODE_TTL_MS = 10 * 60_000;
export const EMAIL_CODE_MAX_CHECKS = 5;

const emailSchema = studentEmailSchema();

/**
 * The email as the API keeps it (trimmed and lowercase, so one inbox is one
 * account), if it's a student's; `undefined` otherwise.
 */
export function parseStudentEmail(input: string): string | undefined {
  const result = emailSchema.safeParse(input);
  return result.success ? result.data : undefined;
}

type RateLimited = { ok: false; error: "rate_limited"; retryAfter: number };

export type RequestCodeResult =
  | { ok: true; expiresAt: Date }
  | { ok: false; error: "invalid_email" }
  | RateLimited
  | { ok: false; error: "email_unavailable"; cause: EmailNotSent };

export type CheckCodeResult =
  | { ok: true; proof: EmailProof; created: boolean }
  | { ok: false; error: "invalid_email" }
  | RateLimited
  | { ok: false; error: "wrong_code" }
  /** Expired, used, replaced by a newer one or never asked for. */
  | { ok: false; error: "code_expired" }
  | { ok: false; error: "code_out_of_checks" };

/** `EMAIL_CODE_LENGTH` digits, from a CSPRNG. */
export function generateCode(): string {
  return randomInt(0, 10 ** EMAIL_CODE_LENGTH)
    .toString()
    .padStart(EMAIL_CODE_LENGTH, "0");
}

/** Today in UTC, `YYYY-MM-DD`: an account keeps the day, never the time. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export type AccountsServiceDeps = {
  accounts: AccountsRepository;
  emailCrypto: EmailCrypto;
  emailSender: EmailSender;
  emailProofs: EmailProofs;
  codeBudget: EmailBudget;
  checkBudget: Budget;
  generateCode?: () => string;
};

export function createAccountsService({
  accounts,
  emailCrypto,
  emailSender,
  emailProofs,
  codeBudget,
  checkBudget,
  generateCode: newCode = generateCode,
}: AccountsServiceDeps) {
  /**
   * Replaces any earlier code. Answers the same whether the email has an
   * account or not, so nobody can find out who has one.
   */
  async function requestCode(
    input: string,
    locale: Locale,
  ): Promise<RequestCodeResult> {
    const email = parseStudentEmail(input);
    if (email === undefined) return { ok: false, error: "invalid_email" };
    const emailHmac = emailCrypto.emailHmac(email);
    const budget = codeBudget(emailHmac.toHex());
    if (!budget.ok) {
      return {
        ok: false,
        error: "rate_limited",
        retryAfter: budget.retryAfter,
      };
    }

    const code = newCode();
    const expiresAt = new Date(Date.now() + EMAIL_CODE_TTL_MS);
    await accounts.saveCode({
      email_hmac: emailHmac,
      code_hash: emailCrypto.codeHash(emailHmac, code),
      expires_at: expiresAt,
    });
    try {
      await emailSender.send(
        codeEmail({ to: email, code, locale, ttlMs: EMAIL_CODE_TTL_MS }),
      );
    } catch (error) {
      if (error instanceof EmailNotSent) {
        return { ok: false, error: "email_unavailable", cause: error };
      }
      throw error;
    }
    return { ok: true, expiresAt };
  }

  /**
   * Checks the email's code. The right one is used up, and finds the email's
   * account or creates it: only then does the answer depend on whether it had
   * one.
   */
  async function checkCode(
    input: string,
    code: string,
  ): Promise<CheckCodeResult> {
    const email = parseStudentEmail(input);
    if (email === undefined) return { ok: false, error: "invalid_email" };
    const budget = checkBudget();
    if (!budget.ok) {
      return {
        ok: false,
        error: "rate_limited",
        retryAfter: budget.retryAfter,
      };
    }

    const emailHmac = emailCrypto.emailHmac(email);
    const now = new Date();
    const spent = await accounts.spendCodeCheck(
      emailHmac,
      now,
      EMAIL_CODE_MAX_CHECKS,
    );
    if (spent === undefined) {
      const state = await accounts.codeState(
        emailHmac,
        now,
        EMAIL_CODE_MAX_CHECKS,
      );
      return {
        ok: false,
        error:
          state === "out_of_checks" ? "code_out_of_checks" : "code_expired",
      };
    }
    const codeHash = emailCrypto.codeHash(emailHmac, code);
    if (!sameHash(spent.code_hash, codeHash)) {
      return {
        ok: false,
        error:
          spent.attempts >= EMAIL_CODE_MAX_CHECKS
            ? "code_out_of_checks"
            : "wrong_code",
      };
    }
    // Another right guess at the same time used it first.
    if (!(await accounts.useCode(emailHmac, codeHash))) {
      return { ok: false, error: "code_expired" };
    }

    const { account, created } = await accounts.findOrCreateAccount({
      number: newAccountNumber(),
      wallet_number: 1,
      email_hmac: emailHmac,
      email_encrypted: emailCrypto.encryptEmail(email, emailHmac),
      created_on: today(),
    });
    return {
      ok: true,
      proof: await emailProofs.sign(account.number),
      created,
    };
  }

  return {
    requestCode,
    checkCode,
    deleteExpiredCodes: () => accounts.deleteExpiredCodes(new Date()),
  };
}

export type AccountsService = ReturnType<typeof createAccountsService>;
