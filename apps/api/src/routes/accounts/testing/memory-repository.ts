import type { AccountNumber } from "#/lib/account-number";
import type {
  AccountsRepository,
  NewChallenge,
  NewEmailCode,
  NewSession,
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
  /** By token hash in hex. */
  sessions: Map<string, NewSession>;
  /** By nonce hash in hex. */
  challenges: Map<string, NewChallenge>;
} {
  const codes = new Map<string, StoredCode>();
  const accounts = new Map<string, StoredAccount>();
  const passkeys = new Map<string, AccountNumber>();
  const walletCreations = new Map<string, number>();
  const sessions = new Map<string, NewSession>();
  const challenges = new Map<string, NewChallenge>();

  /** As the foreign key's cascade does. */
  const removePasskey = (key: string) => {
    passkeys.delete(key);
    for (const [token, session] of sessions) {
      if (keyOf(session.credential_id) === key) sessions.delete(token);
    }
  };

  const removeOtherPasskeys = (
    credentialId: Uint8Array,
    account: AccountNumber,
  ) => {
    for (const [key, owner] of passkeys) {
      if (owner === account && key !== keyOf(credentialId)) removePasskey(key);
    }
  };

  const liveChallenge = (nonceHash: Uint8Array, now: Date) => {
    const challenge = challenges.get(keyOf(nonceHash));
    return challenge !== undefined && challenge.expires_at > now;
  };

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
    sessions,
    challenges,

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

    deleteAccount(number) {
      const entry = [...accounts].find(
        ([, stored]) => stored.number === number,
      );
      if (entry === undefined) return Promise.resolve(false);
      const [emailKey] = entry;
      accounts.delete(emailKey);
      codes.delete(emailKey);
      for (const [key, owner] of passkeys) {
        if (owner === number) removePasskey(key);
      }
      return Promise.resolve(true);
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

    deletePasskey(credentialId, account) {
      if (passkeys.get(keyOf(credentialId)) === account) {
        removePasskey(keyOf(credentialId));
      }
      return Promise.resolve();
    },

    countWalletCreation(day, limit) {
      const count = walletCreations.get(day) ?? 0;
      if (count >= limit) return Promise.resolve(undefined);
      walletCreations.set(day, count + 1);
      return Promise.resolve(count + 1);
    },

    saveChallenge(challenge) {
      const key = keyOf(challenge.nonce_hash);
      if (challenges.has(key)) {
        return Promise.reject(new Error("Duplicate challenge"));
      }
      challenges.set(key, {
        nonce_hash: new Uint8Array(challenge.nonce_hash),
        expires_at: challenge.expires_at,
      });
      return Promise.resolve();
    },

    hasChallenge(nonceHash, now) {
      return Promise.resolve(liveChallenge(nonceHash, now));
    },

    useChallenge(nonceHash, now) {
      const alive = liveChallenge(nonceHash, now);
      if (alive) challenges.delete(keyOf(nonceHash));
      return Promise.resolve(alive);
    },

    deleteExpiredChallenges(now) {
      let deleted = 0;
      for (const [key, challenge] of challenges) {
        if (challenge.expires_at <= now) {
          challenges.delete(key);
          deleted += 1;
        }
      }
      return Promise.resolve(deleted);
    },

    findAccountByPasskey(credentialId) {
      const owner = passkeys.get(keyOf(credentialId));
      const account = [...accounts.values()].find(
        (stored) => stored.number === owner,
      );
      return Promise.resolve(account && copyAccount(account));
    },

    openSession(session, account) {
      if (passkeys.get(keyOf(session.credential_id)) !== account) {
        return Promise.resolve(false);
      }
      if (sessions.has(keyOf(session.token_hash))) {
        return Promise.reject(new Error("Duplicate session"));
      }
      removeOtherPasskeys(session.credential_id, account);
      sessions.set(keyOf(session.token_hash), {
        token_hash: new Uint8Array(session.token_hash),
        credential_id: new Uint8Array(session.credential_id),
        expires_on: session.expires_on,
      });
      return Promise.resolve(true);
    },

    findSession(tokenHash, today) {
      const session = sessions.get(keyOf(tokenHash));
      return Promise.resolve(
        session !== undefined && session.expires_on >= today
          ? passkeys.get(keyOf(session.credential_id))
          : undefined,
      );
    },

    extendSession(tokenHash, expiresOn) {
      const session = sessions.get(keyOf(tokenHash));
      if (session !== undefined && session.expires_on < expiresOn) {
        session.expires_on = expiresOn;
      }
      return Promise.resolve();
    },

    closeSession(tokenHash) {
      sessions.delete(keyOf(tokenHash));
      return Promise.resolve();
    },

    deleteExpiredSessions(today) {
      let deleted = 0;
      for (const [key, session] of sessions) {
        if (session.expires_on < today) {
          sessions.delete(key);
          deleted += 1;
        }
      }
      return Promise.resolve(deleted);
    },
  };
}
