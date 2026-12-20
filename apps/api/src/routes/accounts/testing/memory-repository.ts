import type {
  AccountsRepository,
  NewEmailCode,
  StoredAccount,
} from "#/routes/accounts/repository";

type StoredCode = NewEmailCode & { attempts: number };

const keyOf = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

const sameBytes = (a: Uint8Array, b: Uint8Array) => keyOf(a) === keyOf(b);

const copyAccount = (account: StoredAccount): StoredAccount => ({
  ...account,
  email_hmac: new Uint8Array(account.email_hmac),
  email_encrypted: new Uint8Array(account.email_encrypted),
});

/**
 * The repository in memory, for the routes' unit tests. The contract in
 * `repository-contract.ts` runs against it and against Postgres, so it can't
 * drift from the real one.
 */
export function createMemoryAccountsRepository(): AccountsRepository & {
  codes: Map<string, StoredCode>;
  accounts: Map<string, StoredAccount>;
} {
  const codes = new Map<string, StoredCode>();
  const accounts = new Map<string, StoredAccount>();

  const liveCode = (emailHmac: Uint8Array, now: Date) => {
    const code = codes.get(keyOf(emailHmac));
    return code !== undefined && code.expires_at > now ? code : undefined;
  };

  return {
    codes,
    accounts,

    saveCode(code) {
      codes.set(keyOf(code.email_hmac), {
        email_hmac: new Uint8Array(code.email_hmac),
        code_hash: new Uint8Array(code.code_hash),
        expires_at: code.expires_at,
        attempts: 0,
      });
      return Promise.resolve();
    },

    spendCodeCheck(emailHmac, now, maxChecks) {
      const code = liveCode(emailHmac, now);
      if (code === undefined || code.attempts >= maxChecks) {
        return Promise.resolve(undefined);
      }
      code.attempts += 1;
      return Promise.resolve({
        code_hash: new Uint8Array(code.code_hash),
        attempts: code.attempts,
      });
    },

    codeState(emailHmac, now, maxChecks) {
      const code = liveCode(emailHmac, now);
      return Promise.resolve(
        code !== undefined && code.attempts >= maxChecks
          ? "out_of_checks"
          : "missing",
      );
    },

    useCode(emailHmac, codeHash) {
      const code = codes.get(keyOf(emailHmac));
      if (code === undefined || !sameBytes(code.code_hash, codeHash)) {
        return Promise.resolve(false);
      }
      codes.delete(keyOf(emailHmac));
      return Promise.resolve(true);
    },

    deleteExpiredCodes(now) {
      let deleted = 0;
      for (const [key, code] of codes) {
        if (code.expires_at <= now) {
          codes.delete(key);
          deleted += 1;
        }
      }
      return Promise.resolve(deleted);
    },

    findOrCreateAccount(account) {
      const existing = accounts.get(keyOf(account.email_hmac));
      if (existing !== undefined) {
        return Promise.resolve({
          account: copyAccount(existing),
          created: false,
        });
      }
      if ([...accounts.values()].some((a) => a.number === account.number)) {
        return Promise.reject(
          new Error(`Duplicate account number ${account.number}`),
        );
      }
      accounts.set(keyOf(account.email_hmac), copyAccount(account));
      return Promise.resolve({ account: copyAccount(account), created: true });
    },

    findAccountByEmail(emailHmac) {
      const account = accounts.get(keyOf(emailHmac));
      return Promise.resolve(account && copyAccount(account));
    },
  };
}
