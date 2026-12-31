import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import type { RateLimitName } from "#/config/rate-limits";
import { createEmailCrypto } from "#/lib/email/crypto";
import { createEmailProofs } from "#/lib/email/proof";
import { createEmailOutbox } from "#/lib/email/testing/outbox";
import { log } from "#/lib/logger";
import type { RateLimit } from "#/lib/rate-limit";
import { loggedText, spyOnRequestLogs } from "#/lib/testing/log-spy";
import {
  createEmailCodeBudget,
  createEmailCodeCheckBudget,
  createRateLimiters,
} from "#/plugins/rate-limit";
import { createEmailCodeService } from "#/routes/accounts/email-code-service";
import { accountsRoutes } from "#/routes/accounts/index";
import { createMemoryAccountsRepository } from "#/routes/accounts/testing/memory-repository";
import { unusedWalletDeps } from "#/routes/accounts/testing/unused-wallet-deps";

const NOW = new Date("2026-12-20T12:00:00Z");
const EMAIL = "ana@inlumine.ual.es";

let logs: ReturnType<typeof spyOnRequestLogs>;

beforeEach(() => {
  vi.setSystemTime(NOW);
  logs = spyOnRequestLogs();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup({
  limits = {},
  codes,
}: {
  limits?: Partial<Record<RateLimitName, RateLimit>>;
  /** The codes to send, in order; random ones if not given. */
  codes?: string[];
} = {}) {
  const repository = createMemoryAccountsRepository();
  const outbox = createEmailOutbox();
  const proofs = createEmailProofs(new Uint8Array(32).fill(7));
  const limiters = createRateLimiters(limits);
  const service = createEmailCodeService({
    accounts: repository,
    emailCrypto: createEmailCrypto({
      encryptionKey: new Uint8Array(32).fill(1),
      lookupKey: new Uint8Array(32).fill(2),
    }),
    emailSender: outbox,
    emailProofs: proofs,
    codeBudget: createEmailCodeBudget(limiters),
    checkBudget: createEmailCodeCheckBudget(limiters),
    ...(codes === undefined
      ? {}
      : {
          generateCode: () => {
            const code = codes.shift();
            if (code === undefined) throw new Error("Out of test codes");
            return code;
          },
        }),
  });
  const app = accountsRoutes({
    emailCodes: service,
    ...unusedWalletDeps(proofs, limiters),
  });

  const post = (path: string, body: unknown) =>
    app.handle(
      new Request(`http://localhost/accounts${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  const requestCode = (email: string = EMAIL, locale: string = "es") =>
    post("/email-codes", { email, locale });
  const checkCode = (code: string, email: string = EMAIL) =>
    post("/email-codes/check", { email, code });
  /** The code in the last email sent. */
  const lastCode = () => {
    const code = /\b(\d{6})\b/.exec(outbox.sent.at(-1)?.text ?? "")?.[1];
    if (code === undefined) throw new Error("No code was sent");
    return code;
  };
  const wrongCode = () => (lastCode() === "000000" ? "000001" : "000000");

  return {
    repository,
    outbox,
    proofs,
    service,
    requestCode,
    checkCode,
    post,
    lastCode,
    wrongCode,
  };
}

async function jsonOf(response: Response): Promise<object> {
  return z
    .object({})
    .loose()
    .parse(await response.json());
}

function tokenOf(body: object): string {
  return z.object({ token: z.string() }).parse(body).token;
}

/** Everything logged in the test, as text. */
describe("POST /accounts/email-codes", () => {
  it("sends a six-digit code that expires in 10 minutes", async () => {
    const { requestCode, outbox, lastCode } = setup();

    const response = await requestCode();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      expiresAt: "2026-12-20T12:10:00.000Z",
    });
    expect(outbox.sent).toHaveLength(1);
    expect(outbox.sent[0]?.to).toBe(EMAIL);
    expect(outbox.sent[0]?.subject).not.toMatch(/\d{6}/);
    expect(lastCode()).toMatch(/^\d{6}$/);
  });

  it("sends it to the email as the API keeps it: trimmed and lowercase", async () => {
    const { requestCode, outbox } = setup();

    await requestCode("  Ana@INLUMINE.ual.es ");

    expect(outbox.sent[0]?.to).toBe(EMAIL);
  });

  it("keeps the code's hash, never the code or the email", async () => {
    const { requestCode, repository, lastCode } = setup();

    await requestCode();

    const stored = [...repository.codes.values()]
      .flatMap((code) => [code.email_hmac, code.code_hash])
      .map((bytes) => Buffer.from(bytes).toString("latin1"))
      .join();
    expect(stored).not.toContain(lastCode());
    expect(stored).not.toContain("ana");
  });

  it("takes both student domains", async () => {
    const { requestCode } = setup();

    expect((await requestCode("ana@ual.es")).status).toBe(200);
    expect((await requestCode("ana@inlumine.ual.es")).status).toBe(200);
  });

  it.each([
    "ana@gmail.com",
    "ana@evil.ual.es",
    "ana@ual.es.evil.com",
    "ana@inlumine.ual.es@gmail.com",
    "not an email",
  ])("refuses %s, sending nothing", async (email) => {
    const { requestCode, outbox, repository } = setup();

    const response = await requestCode(email);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_email" });
    expect(outbox.sent).toEqual([]);
    expect(repository.codes.size).toBe(0);
  });

  it("refuses a body without an email", async () => {
    const { post } = setup();

    const response = await post("/email-codes", { locale: "es" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_body" });
  });

  it.each([
    ["en", "Your uallet code", "It expires in 10 minutes", "Caduca"],
    ["es", "Tu código de uallet", "Caduca en 10 minutos", "expires"],
  ])("writes the email only in %s", async (locale, subject, text, other) => {
    const { requestCode, outbox } = setup();

    await requestCode(EMAIL, locale);

    expect(outbox.sent[0]?.subject).toBe(subject);
    expect(outbox.sent[0]?.text).toContain(text);
    expect(outbox.sent[0]?.text).not.toContain(other);
  });

  it.each([{ email: EMAIL }, { email: EMAIL, locale: "fr" }])(
    "refuses %j, without a language it has, sending nothing",
    async (body) => {
      const { post, outbox } = setup();

      const response = await post("/email-codes", body);

      expect(response.status).toBe(400);
      await expect(response.json()).resolves.toEqual({ error: "invalid_body" });
      expect(outbox.sent).toEqual([]);
    },
  );

  it("answers the same whether the email has an account or not", async () => {
    const { requestCode, checkCode, lastCode } = setup();
    const before = Object.keys(await jsonOf(await requestCode()));
    await checkCode(lastCode());
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));

    const after = await requestCode();

    expect(after.status).toBe(200);
    expect(Object.keys(await jsonOf(after))).toEqual(before);
  });

  it("sends one code a minute per email", async () => {
    const { requestCode, outbox } = setup();
    await requestCode();

    const response = await requestCode();

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    await expect(response.json()).resolves.toEqual({ error: "rate_limited" });
    expect(outbox.sent).toHaveLength(1);
    expect((await requestCode("ana@ual.es")).status).toBe(200);
  });

  it("has a limit for everybody", async () => {
    const { requestCode } = setup({
      limits: { emailCodesSent: { burst: 1, refillMs: 1_000 } },
    });
    await requestCode();

    expect((await requestCode("ana@ual.es")).status).toBe(429);
  });

  it("spends nothing on an email it refuses", async () => {
    const { requestCode } = setup({
      limits: { emailCodesSent: { burst: 1, refillMs: 1_000 } },
    });
    await requestCode("ana@gmail.com");

    expect((await requestCode()).status).toBe(200);
  });

  it("answers 503 when the email can't be sent, logging no address", async () => {
    const { requestCode, outbox } = setup();
    outbox.failing = true;

    const response = await requestCode();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "email_unavailable",
    });
    expect(logs.error).toHaveBeenCalledWith(
      { code: "ECONNECTION", responseCode: undefined },
      "Couldn't send an email code",
    );
    expect(loggedText(logs)).not.toContain("ana");
  });
});

describe("POST /accounts/email-codes/check", () => {
  it("takes the right code and answers with a proof of the account's email", async () => {
    const { requestCode, checkCode, lastCode, proofs, repository } = setup();
    await requestCode();

    const response = await checkCode(lastCode());

    expect(response.status).toBe(200);
    const body = await jsonOf(response);
    expect(body).toEqual({
      token: expect.any(String) as unknown,
      expiresAt: "2026-12-20T12:15:00.000Z",
    });
    const [account] = repository.accounts.values();
    await expect(proofs.verify(tokenOf(body))).resolves.toBe(account?.number);
  });

  it("creates the account with a random number, wallet 1 and today's date", async () => {
    const { requestCode, checkCode, lastCode, repository } = setup();
    await requestCode();

    await checkCode(lastCode());

    const accounts = [...repository.accounts.values()];
    expect(accounts).toEqual([
      expect.objectContaining({
        number: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
        wallet_number: 1,
        created_on: "2026-12-20",
      }),
    ]);
    expect(
      Buffer.from(accounts[0]?.email_encrypted ?? []).includes("ana"),
    ).toBe(false);
  });

  it("works once", async () => {
    const { requestCode, checkCode, lastCode } = setup();
    await requestCode();
    const code = lastCode();
    await checkCode(code);

    const response = await checkCode(code);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "code_expired" });
  });

  it("never gives an email a second account", async () => {
    const { requestCode, checkCode, lastCode, repository, proofs } = setup();
    await requestCode();
    const first = tokenOf(await jsonOf(await checkCode(lastCode())));
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));
    await requestCode("ANA@inlumine.ual.es");

    const second = tokenOf(await jsonOf(await checkCode(lastCode())));

    expect(repository.accounts.size).toBe(1);
    expect(await proofs.verify(second)).toBe(await proofs.verify(first));
  });

  it("refuses a wrong code, and leaves the right one working", async () => {
    const { requestCode, checkCode, lastCode, wrongCode } = setup();
    await requestCode();

    const response = await checkCode(wrongCode());

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "wrong_code" });
    expect((await checkCode(lastCode())).status).toBe(200);
  });

  it("allows 5 checks, the right code included", async () => {
    const { requestCode, checkCode, lastCode, wrongCode } = setup();
    await requestCode();
    for (let check = 1; check < 5; check++) {
      // oxlint-disable-next-line no-await-in-loop -- each check counts the one before
      expect(await (await checkCode(wrongCode())).json()).toEqual({
        error: "wrong_code",
      });
    }

    const fifth = await checkCode(wrongCode());
    const right = await checkCode(lastCode());

    await expect(fifth.json()).resolves.toEqual({
      error: "code_out_of_checks",
    });
    await expect(right.json()).resolves.toEqual({
      error: "code_out_of_checks",
    });
  });

  it("refuses a code after 10 minutes", async () => {
    const { requestCode, checkCode, lastCode } = setup();
    await requestCode();
    vi.setSystemTime(new Date(NOW.getTime() + 10 * 60_000));

    const response = await checkCode(lastCode());

    await expect(response.json()).resolves.toEqual({ error: "code_expired" });
  });

  it("takes only the last code asked for", async () => {
    const { requestCode, checkCode } = setup({ codes: ["111111", "222222"] });
    await requestCode();
    vi.setSystemTime(new Date(NOW.getTime() + 60_000));
    await requestCode();

    await expect((await checkCode("111111")).json()).resolves.toEqual({
      error: "wrong_code",
    });
    expect((await checkCode("222222")).status).toBe(200);
  });

  it("refuses a code for an email that never asked for one", async () => {
    const { checkCode } = setup();

    const response = await checkCode("123456");

    await expect(response.json()).resolves.toEqual({ error: "code_expired" });
  });

  it("refuses another domain", async () => {
    const { checkCode } = setup();

    const response = await checkCode("123456", "ana@gmail.com");

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_email" });
  });

  it.each(["12345", "1234567", "12345a", ""])(
    "refuses %j as a code without spending a check",
    async (code) => {
      const { requestCode, checkCode, lastCode, repository } = setup();
      await requestCode();

      const response = await checkCode(code);

      await expect(response.json()).resolves.toEqual({ error: "invalid_body" });
      expect([...repository.codes.values()][0]?.attempts).toBe(0);
      expect((await checkCode(lastCode())).status).toBe(200);
    },
  );

  it("has a limit for everybody", async () => {
    const { requestCode, checkCode, wrongCode } = setup({
      limits: { emailCodeChecks: { burst: 1, refillMs: 1_000 } },
    });
    await requestCode();
    await checkCode(wrongCode());

    const response = await checkCode(wrongCode());

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("1");
  });

  it("logs no email, code or account", async () => {
    const { requestCode, checkCode, lastCode, wrongCode, repository } = setup();
    await requestCode();
    await checkCode(wrongCode());
    const code = lastCode();
    // `logs` misses the request's line, which `log` itself writes.
    const requestError = vi.spyOn(log, "error");
    vi.spyOn(repository, "useCode").mockRejectedValueOnce(
      new Error(`Key (ana@ual.es) ${code}`),
    );
    await checkCode(code);
    await vi.waitFor(() => {
      expect(requestError).toHaveBeenCalledOnce();
    });
    await checkCode(code);

    const logged =
      loggedText(logs) + loggedText({ ...logs, error: requestError });
    const [account] = repository.accounts.values();
    expect(logged).toContain("Request failed");
    // As a word: the stack's paths may have it inside another.
    expect(logged).not.toMatch(/\bana\b/);
    expect(logged).not.toContain(code);
    expect(logged).not.toContain(account?.number);
    expect(logs.info).toHaveBeenCalledWith("Email code accepted");
  });
});

describe("deleteExpiredCodes", () => {
  it("deletes the codes that have expired", async () => {
    const { requestCode, service, repository } = setup();
    await requestCode();
    await requestCode("ana@ual.es");

    await expect(service.deleteExpiredCodes()).resolves.toBe(0);
    vi.setSystemTime(new Date(NOW.getTime() + 10 * 60_000));
    await expect(service.deleteExpiredCodes()).resolves.toBe(2);
    expect(repository.codes.size).toBe(0);
  });
});
