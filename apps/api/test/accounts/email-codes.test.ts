import { randomBytes } from "node:crypto";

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

import type { Db } from "#/lib/db/index";
import { createEmailCrypto } from "#/lib/email/crypto";
import { createEmailProofs } from "#/lib/email/proof";
import { createSmtpSender } from "#/lib/email/sender";
import { spyOnRequestLogs } from "#/lib/testing/log-spy";
import {
  createEmailCodeBudget,
  createEmailCodeCheckBudget,
  createRateLimiters,
} from "#/plugins/rate-limit";
import { createEmailCodeService } from "#/routes/accounts/email-code-service";
import { accountsRoutes } from "#/routes/accounts/index";
import { createAccountsRepository } from "#/routes/accounts/repository";
import { unusedWalletDeps } from "#/routes/accounts/testing/unused-wallet-deps";
import { createMigratedTestDatabase } from "#test/database";
import { emailsTo, lastCodeTo } from "#test/mailpit";

const emailCrypto = createEmailCrypto({
  encryptionKey: randomBytes(32),
  lookupKey: randomBytes(32),
});
const proofs = createEmailProofs(randomBytes(32));

let db: Db;
let logs: ReturnType<typeof spyOnRequestLogs>;

beforeEach(async () => {
  db = await createMigratedTestDatabase();
  logs = spyOnRequestLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** A new student's email: every test file shares one Mailpit. */
function newEmail(): string {
  return `student-${randomBytes(6).toString("hex")}@inlumine.ual.es`;
}

function setup() {
  const sender = createSmtpSender({
    url: inject("smtpUrl"),
    from: "uallet <no-reply@uallet.localhost>",
  });
  // One code a minute would make every test wait.
  const limiters = createRateLimiters({
    emailCodeResend: { burst: 10, refillMs: 1_000 },
    emailCodesPerEmail: { burst: 10, refillMs: 1_000 },
  });
  const app = accountsRoutes({
    ...unusedWalletDeps(proofs, limiters),
    emailCodes: createEmailCodeService({
      accounts: createAccountsRepository(db),
      emailCrypto,
      emailSender: sender,
      emailProofs: proofs,
      codeBudget: createEmailCodeBudget(limiters),
      checkBudget: createEmailCodeCheckBudget(limiters),
    }),
  });
  const post = (path: string, body: unknown) =>
    app.handle(
      new Request(`http://localhost/accounts${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  return {
    requestCode: (email: string) =>
      post("/email-codes", { email, locale: "es" }),
    checkCode: (email: string, code: string) =>
      post("/email-codes/check", { email, code }),
    close: () => {
      sender.close();
    },
  };
}

async function errorOf(response: Response): Promise<string> {
  return z.object({ error: z.string() }).parse(await response.json()).error;
}

async function tokenOf(response: Response): Promise<string> {
  return z.object({ token: z.string() }).parse(await response.json()).token;
}

/** Every value of both tables, as text and as bytes in Latin-1. */
async function everythingStored(): Promise<string> {
  const accounts = await db.selectFrom("accounts").selectAll().execute();
  const codes = await db.selectFrom("email_codes").selectAll().execute();
  return [...accounts, ...codes]
    .flatMap((row): unknown[] => Object.values(row))
    .map((value: unknown) =>
      value instanceof Uint8Array
        ? Buffer.from(value).toString("latin1")
        : String(value),
    )
    .join("\n");
}

function wrong(code: string): string {
  return code === "000000" ? "000001" : "000000";
}

describe("email codes over SMTP and Postgres", () => {
  it("sends a code by email and opens the account with it", async () => {
    const { requestCode, checkCode, close } = setup();
    const email = newEmail();

    expect((await requestCode(email)).status).toBe(200);
    const code = await lastCodeTo(email);
    const response = await checkCode(email, code);

    expect(response.status).toBe(200);
    const account = await proofs.verify(await tokenOf(response));
    const rows = await db.selectFrom("accounts").selectAll().execute();
    expect(rows.map((row) => row.number)).toEqual([account]);
    close();
  });

  it("keeps no email, code or address in clear", async () => {
    const { requestCode, checkCode, close } = setup();
    const email = newEmail();
    await requestCode(email);
    const code = await lastCodeTo(email);

    const local = email.slice(0, email.indexOf("@"));
    expect(await everythingStored()).not.toContain(local);
    expect(await everythingStored()).not.toContain(code);
    await checkCode(email, code);

    const [row] = await db.selectFrom("accounts").selectAll().execute();
    expect(await everythingStored()).not.toContain(local);
    expect(row?.created_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(
      row && emailCrypto.decryptEmail(row.email_encrypted, row.email_hmac),
    ).toBe(email);
    close();
  });

  it("never gives two accounts the same email", async () => {
    const { requestCode, checkCode, close } = setup();
    const email = newEmail();

    await requestCode(email);
    const first = await tokenOf(
      await checkCode(email, await lastCodeTo(email)),
    );
    await requestCode(email.toUpperCase());
    const second = await tokenOf(
      await checkCode(email, await lastCodeTo(email)),
    );

    const { count } = await db
      .selectFrom("accounts")
      .select((eb) => eb.fn.countAll<bigint>().as("count"))
      .executeTakeFirstOrThrow();
    expect(count).toBe(1n);
    expect(await proofs.verify(second)).toBe(await proofs.verify(first));
    close();
  });

  it("refuses a wrong code, then the right one after 5 checks", async () => {
    const { requestCode, checkCode, close } = setup();
    const email = newEmail();
    await requestCode(email);
    const code = await lastCodeTo(email);

    const errors = [];
    for (let check = 0; check < 5; check++) {
      // oxlint-disable-next-line no-await-in-loop -- each check counts the one before
      errors.push(await errorOf(await checkCode(email, wrong(code))));
    }
    errors.push(await errorOf(await checkCode(email, code)));

    expect(errors).toEqual([
      "wrong_code",
      "wrong_code",
      "wrong_code",
      "wrong_code",
      "code_out_of_checks",
      "code_out_of_checks",
    ]);
    close();
  });

  it("refuses a code after 10 minutes, and then deletes it", async () => {
    const { requestCode, checkCode, close } = setup();
    const email = newEmail();
    await requestCode(email);
    const code = await lastCodeTo(email);
    vi.setSystemTime(new Date(Date.now() + 10 * 60_000));

    expect(await errorOf(await checkCode(email, code))).toBe("code_expired");
    await expect(
      createAccountsRepository(db).deleteExpiredCodes(new Date()),
    ).resolves.toBe(1);
    close();
  });

  it("refuses an email outside the university, sending nothing", async () => {
    const { requestCode, close } = setup();
    const email = `student-${randomBytes(6).toString("hex")}@gmail.com`;

    expect(await errorOf(await requestCode(email))).toBe("invalid_email");
    expect(await emailsTo(email)).toEqual([]);
    close();
  });

  it("logs no email or code", async () => {
    const { requestCode, checkCode, close } = setup();
    const email = newEmail();
    await requestCode(email);
    const code = await lastCodeTo(email);
    await checkCode(email, wrong(code));
    await checkCode(email, code);

    const logged = JSON.stringify([
      logs.info.mock.calls,
      logs.warn.mock.calls,
      logs.error.mock.calls,
    ]);
    expect(logged).not.toContain(email.slice(0, email.indexOf("@")));
    expect(logged).not.toContain(code);
    close();
  });

  it("answers 503 when the SMTP server can't be reached", async () => {
    const sender = createSmtpSender({
      url: "smtp://127.0.0.1:1",
      from: "uallet <no-reply@uallet.localhost>",
    });
    const limiters = createRateLimiters();
    const app = accountsRoutes({
      ...unusedWalletDeps(proofs, limiters),
      emailCodes: createEmailCodeService({
        accounts: createAccountsRepository(db),
        emailCrypto,
        emailSender: sender,
        emailProofs: proofs,
        codeBudget: createEmailCodeBudget(limiters),
        checkBudget: createEmailCodeCheckBudget(limiters),
      }),
    });

    const response = await app.handle(
      new Request("http://localhost/accounts/email-codes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: newEmail(), locale: "es" }),
      }),
    );

    expect(response.status).toBe(503);
    expect(logs.error).toHaveBeenCalledWith(
      { code: expect.any(String) as unknown, responseCode: undefined },
      "Couldn't send an email code",
    );
    sender.close();
  });
});
