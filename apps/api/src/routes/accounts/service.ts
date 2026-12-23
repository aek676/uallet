import { randomInt } from "node:crypto";

import { studentEmailSchema } from "@repo/accounts/student-email";
import type { Locale } from "@repo/i18n/locales";

import { newAccountNumber } from "#/lib/account-number";
import { type EmailCrypto, sameHash } from "#/lib/email/crypto";
import type { EmailProof, EmailProofs } from "#/lib/email/proof";
import { EmailNotSent, type EmailSender } from "#/lib/email/sender";
import type { Budget, EmailBudget } from "#/plugins/rate-limit";
import type { AccountsRepository } from "#/routes/accounts/repository";

export const EMAIL_CODE_TTL_MS = 10 * 60_000;
export const EMAIL_CODE_MAX_CHECKS = 5;

const studentEmail = studentEmailSchema();

/**
 * The email as the API keeps it (trimmed and lowercase, so one inbox is one
 * account), if it's a student's; `undefined` otherwise.
 */
export function parseStudentEmail(input: string): string | undefined {
  const result = studentEmail.safeParse(input);
  return result.success ? result.data : undefined;
}

export class InvalidEmail extends Error {}
export class RateLimited extends Error {
  readonly retryAfter: number;

  constructor(retryAfter: number) {
    super("Rate limited");
    this.retryAfter = retryAfter;
  }
}
export class EmailUnavailable extends Error {
  readonly reason: EmailNotSent;

  constructor(reason: EmailNotSent) {
    super("Couldn't send the email");
    this.reason = reason;
  }
}
export class WrongCode extends Error {}
/** Expired, used, replaced by a newer one or never asked for. */
export class CodeExpired extends Error {}
export class OutOfChecks extends Error {}

/** Six digits, from a CSPRNG: a million possible codes. */
export function generateCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

const CODE_EMAIL_TEXTS: Record<
  Locale,
  { subject: string; text: (code: string, minutes: number) => string[] }
> = {
  en: {
    subject: "Your uallet code",
    text: (code, minutes) => [
      `Your uallet code is ${code}. It expires in ${minutes} minutes.`,
      "If you didn't ask for it, ignore this email: nobody can get in without the code.",
    ],
  },
  es: {
    subject: "Tu código de uallet",
    text: (code, minutes) => [
      `Tu código de uallet es ${code}. Caduca en ${minutes} minutos.`,
      "Si no lo has pedido, ignora este correo: nadie puede entrar sin el código.",
    ],
  },
};

/**
 * In the language the app was in when it asked for the code. The code goes in
 * the body only: subjects end up in more logs and previews.
 */
export function codeEmail(to: string, code: string, locale: Locale) {
  const { subject, text } = CODE_EMAIL_TEXTS[locale];
  return {
    to,
    subject,
    text: text(code, EMAIL_CODE_TTL_MS / 60_000).join("\n"),
  };
}

/** Today in UTC, `YYYY-MM-DD`: an account keeps the day, never the time. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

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
   * Sends a new code to a student's email, in the language given, which
   * replaces any earlier one.
   * Answers the same whether the email has an account or not.
   */
  async function requestCode(
    input: string,
    locale: Locale,
  ): Promise<
    { expiresAt: Date } | InvalidEmail | RateLimited | EmailUnavailable
  > {
    const email = parseStudentEmail(input);
    if (email === undefined) return new InvalidEmail();
    const emailHmac = emailCrypto.emailHmac(email);
    const budget = codeBudget(hex(emailHmac));
    if (!budget.ok) return new RateLimited(budget.retryAfter);

    const code = newCode();
    const expiresAt = new Date(Date.now() + EMAIL_CODE_TTL_MS);
    await accounts.saveCode({
      email_hmac: emailHmac,
      code_hash: emailCrypto.codeHash(emailHmac, code),
      expires_at: expiresAt,
    });
    try {
      await emailSender.send(codeEmail(email, code, locale));
    } catch (error) {
      if (error instanceof EmailNotSent) return new EmailUnavailable(error);
      throw error;
    }
    return { expiresAt };
  }

  /**
   * Checks the email's code. The right one is used up, and finds the email's
   * account or creates it: only then does the answer depend on whether it had
   * one.
   */
  async function checkCode(
    input: string,
    code: string,
  ): Promise<
    | { proof: EmailProof; created: boolean }
    | InvalidEmail
    | RateLimited
    | WrongCode
    | CodeExpired
    | OutOfChecks
  > {
    const email = parseStudentEmail(input);
    if (email === undefined) return new InvalidEmail();
    const budget = checkBudget();
    if (!budget.ok) return new RateLimited(budget.retryAfter);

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
      return state === "out_of_checks" ? new OutOfChecks() : new CodeExpired();
    }
    const codeHash = emailCrypto.codeHash(emailHmac, code);
    if (!sameHash(spent.code_hash, codeHash)) {
      return spent.attempts >= EMAIL_CODE_MAX_CHECKS
        ? new OutOfChecks()
        : new WrongCode();
    }
    // Another right guess at the same time used it first.
    if (!(await accounts.useCode(emailHmac, codeHash))) {
      return new CodeExpired();
    }

    const { account, created } = await accounts.findOrCreateAccount({
      number: newAccountNumber(),
      wallet_number: 1,
      email_hmac: emailHmac,
      email_encrypted: emailCrypto.encryptEmail(email, emailHmac),
      created_on: today(),
    });
    return { proof: await emailProofs.sign(account.number), created };
  }

  return {
    requestCode,
    checkCode,
    deleteExpiredCodes: () => accounts.deleteExpiredCodes(new Date()),
  };
}

export type AccountsService = ReturnType<typeof createAccountsService>;
