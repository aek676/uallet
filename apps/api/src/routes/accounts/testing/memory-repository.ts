import type { AccountNumber } from "#/lib/account-number";
import type {
  AccountsRepository,
  NewEmailCode,
  StoredAccount,
} from "#/routes/accounts/repository";

type StoredCode = NewEmailCode & { attempts: number };

const keyOf = (bytes: Uint8Array) => bytes.toHex();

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
  /** By credential id in hex. */
  passkeys: Map<string, AccountNumber>;
  /** By day. */
  walletCreations: Map<string, number>;
} {
  const codes = new Map<string, StoredCode>();
  const accounts = new Map<string, StoredAccount>();
  const passkeys = new Map<string, AccountNumber>();
  const walletCreations = new Map<string, number>();

  const accountExists = (number: AccountNumber) =>
    [...accounts.values()].some((account) => account.number === number);

  const liveCode = (emailHmac: Uint8Array, now: Date) => {
    const code = codes.get(keyOf(emailHmac));
    return code !== undefined && code.expires_at > now ? code : undefined;
  };

  return {
    codes,
    accounts,
    passkeys,
    walletCreations,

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
      if (accountExists(account.number)) {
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

    findAccount(number) {
      const account = [...accounts.values()].find(
        (stored) => stored.number === number,
      );
      return Promise.resolve(account && copyAccount(account));
    },

    savePasskey(credentialId, account) {
      const owner = passkeys.get(keyOf(credentialId));
      if (owner !== undefined) return Promise.resolve(owner === account);
      if (!accountExists(account)) {
        return Promise.reject(
          new Error(`Foreign key: no account ${account} for the passkey`),
        );
      }
      passkeys.set(keyOf(credentialId), account);
      return Promise.resolve(true);
    },

    hasPasskey(credentialId, account) {
      return Promise.resolve(passkeys.get(keyOf(credentialId)) === account);
    },

    keepOnlyPasskey(credentialId, account) {
      for (const [key, owner] of passkeys) {
        if (owner === account && key !== keyOf(credentialId)) {
          passkeys.delete(key);
        }
      }
      return Promise.resolve();
    },

    deletePasskey(credentialId, account) {
      if (passkeys.get(keyOf(credentialId)) === account) {
        passkeys.delete(keyOf(credentialId));
      }
      return Promise.resolve();
    },

    countWalletCreation(day, limit) {
      const count = walletCreations.get(day) ?? 0;
      if (count >= limit) return Promise.resolve(undefined);
      walletCreations.set(day, count + 1);
      return Promise.resolve(count + 1);
    },
  };
}
