import type { Selectable } from "kysely";

import { type AccountNumber, isAccountNumber } from "#/lib/account-number";
import type { Db } from "#/lib/db/index";
import type {
  AccountsTable,
  ChallengesTable,
  SessionsTable,
} from "#/lib/db/schema";

export type StoredAccount = Omit<Selectable<AccountsTable>, "number"> & {
  number: AccountNumber;
};

export type NewEmailCode = {
  email_hmac: Uint8Array;
  code_hash: Uint8Array;
  expires_at: Date;
};

/** A code that took one more check: its hash, to compare with the guess. */
export type SpentCode = { code_hash: Uint8Array; attempts: number };

export type NewSession = Selectable<SessionsTable>;

export type NewChallenge = Selectable<ChallengesTable>;

export type AccountsRepository = {
  /**
   * Saves the email's code, replacing any earlier one with its attempts: only
   * the last code asked for works.
   */
  saveCode(code: NewEmailCode): Promise<void>;
  /**
   * Spends one check of the email's code, if it hasn't expired at `now` and
   * has checks left, in one statement: two guesses at once can't both get the
   * last one. The code after spending it, or `undefined`: then `codeState`
   * says why.
   */
  spendCodeCheck(
    emailHmac: Uint8Array,
    now: Date,
    maxChecks: number,
  ): Promise<SpentCode | undefined>;
  /** Why a check couldn't be spent: the code is out of checks, or gone. */
  codeState(
    emailHmac: Uint8Array,
    now: Date,
    maxChecks: number,
  ): Promise<"out_of_checks" | "missing">;
  /**
   * Deletes the email's code if it's still this one, so it works once: of two
   * right guesses at once, one deletes it. `false` if it was already gone or
   * replaced.
   */
  useCode(emailHmac: Uint8Array, codeHash: Uint8Array): Promise<boolean>;
  /** Deletes the codes expired at `now`: how many. */
  deleteExpiredCodes(now: Date): Promise<number>;
  /**
   * The account with this email, created with `account` if there's none: the
   * unique `email_hmac` makes two at once end with one account.
   */
  findOrCreateAccount(
    account: StoredAccount,
  ): Promise<{ account: StoredAccount; created: boolean }>;
  findAccountByEmail(emailHmac: Uint8Array): Promise<StoredAccount | undefined>;
  findAccount(number: AccountNumber): Promise<StoredAccount | undefined>;
  /**
   * Deletes the account and its email's pending code, all or nothing. Its
   * passkeys and their sessions go with it. `false` if it was already gone.
   */
  deleteAccount(number: AccountNumber): Promise<boolean>;
  /**
   * Stores the account's passkey. `true` if stored or already this account's,
   * `false` if it's another account's: it never moves.
   */
  savePasskey(
    credentialId: Uint8Array,
    account: AccountNumber,
  ): Promise<boolean>;
  /** Whether this is one of the account's passkeys. */
  hasPasskey(
    credentialId: Uint8Array,
    account: AccountNumber,
  ): Promise<boolean>;
  /** Deletes the passkey, only if it's this account's. */
  deletePasskey(
    credentialId: Uint8Array,
    account: AccountNumber,
  ): Promise<void>;
  /**
   * Counts one more wallet creation on `day` (`YYYY-MM-DD`), if fewer than
   * `limit` were counted, in one statement: creations at once can't pass the
   * limit. The count including this one, or `undefined` if the limit was
   * already reached: then nothing changes.
   */
  countWalletCreation(day: string, limit: number): Promise<number | undefined>;
  saveChallenge(challenge: NewChallenge): Promise<void>;
  /** Whether the challenge is alive at `now`. Doesn't use it up. */
  hasChallenge(nonceHash: Uint8Array, now: Date): Promise<boolean>;
  /**
   * Deletes the challenge if it's alive at `now`, so it works once: of two at
   * once, one gets `true`.
   */
  useChallenge(nonceHash: Uint8Array, now: Date): Promise<boolean>;
  /** Deletes the challenges expired at `now`: how many. */
  deleteExpiredChallenges(now: Date): Promise<number>;
  findAccountByPasskey(
    credentialId: Uint8Array,
  ): Promise<StoredAccount | undefined>;
  /**
   * Opens a session for the account's passkey, and deletes its other passkeys
   * with their sessions, all or nothing: two at once take turns, so one passkey
   * is left. `false` if the passkey is no longer the account's: then nothing
   * changes.
   */
  openSession(session: NewSession, account: AccountNumber): Promise<boolean>;
  /** Whose session this is, if it still works on `today` (`YYYY-MM-DD`). */
  findSession(
    tokenHash: Uint8Array,
    today: string,
  ): Promise<AccountNumber | undefined>;
  /**
   * Moves the session's last day to `expiresOn` if that's later: at most one
   * write a day.
   */
  extendSession(tokenHash: Uint8Array, expiresOn: string): Promise<void>;
  closeSession(tokenHash: Uint8Array): Promise<void>;
  /** Deletes the sessions whose last day is before `today`: how many. */
  deleteExpiredSessions(today: string): Promise<number>;
};

/** `pg` reads `bytea` as a `Buffer`: a plain `Uint8Array`, as it was written. */
function bytes(buffer: Uint8Array): Uint8Array {
  return new Uint8Array(buffer);
}

function toAccountNumber(number: string): AccountNumber {
  // Postgres gives a `uuid` back lowercase, as `newAccountNumber` wrote it.
  if (!isAccountNumber(number)) {
    throw new Error("An account number isn't a lowercase UUID");
  }
  return number;
}

function toAccount(row: Selectable<AccountsTable>): StoredAccount {
  return {
    number: toAccountNumber(row.number),
    wallet_number: row.wallet_number,
    email_hmac: bytes(row.email_hmac),
    email_encrypted: bytes(row.email_encrypted),
    created_on: row.created_on,
  };
}

export function createAccountsRepository(db: Db): AccountsRepository {
  async function findAccountByEmail(emailHmac: Uint8Array) {
    const row = await db
      .selectFrom("accounts")
      .selectAll()
      .where("email_hmac", "=", emailHmac)
      .executeTakeFirst();
    return row && toAccount(row);
  }

  return {
    async saveCode(code) {
      await db
        .insertInto("email_codes")
        .values({ ...code, attempts: 0 })
        .onConflict((conflict) =>
          conflict.column("email_hmac").doUpdateSet({
            code_hash: code.code_hash,
            attempts: 0,
            expires_at: code.expires_at,
          }),
        )
        .execute();
    },

    async spendCodeCheck(emailHmac, now, maxChecks) {
      const row = await db
        .updateTable("email_codes")
        .set((eb) => ({ attempts: eb("attempts", "+", 1) }))
        .where("email_hmac", "=", emailHmac)
        .where("expires_at", ">", now)
        .where("attempts", "<", maxChecks)
        .returning(["code_hash", "attempts"])
        .executeTakeFirst();
      return row && { code_hash: bytes(row.code_hash), attempts: row.attempts };
    },

    async codeState(emailHmac, now, maxChecks) {
      const row = await db
        .selectFrom("email_codes")
        .select("attempts")
        .where("email_hmac", "=", emailHmac)
        .where("expires_at", ">", now)
        .executeTakeFirst();
      return row !== undefined && row.attempts >= maxChecks
        ? "out_of_checks"
        : "missing";
    },

    async useCode(emailHmac, codeHash) {
      const { numDeletedRows } = await db
        .deleteFrom("email_codes")
        .where("email_hmac", "=", emailHmac)
        .where("code_hash", "=", codeHash)
        .executeTakeFirstOrThrow();
      return numDeletedRows > 0n;
    },

    async deleteExpiredCodes(now) {
      const { numDeletedRows } = await db
        .deleteFrom("email_codes")
        .where("expires_at", "<=", now)
        .executeTakeFirstOrThrow();
      return Number(numDeletedRows);
    },

    async findOrCreateAccount(account) {
      const inserted = await db
        .insertInto("accounts")
        .values(account)
        .onConflict((conflict) => conflict.column("email_hmac").doNothing())
        .returningAll()
        .executeTakeFirst();
      if (inserted !== undefined) {
        return { account: toAccount(inserted), created: true };
      }
      const existing = await findAccountByEmail(account.email_hmac);
      if (existing === undefined) {
        throw new Error("The account with this email vanished");
      }
      return { account: existing, created: false };
    },

    findAccountByEmail,

    async findAccount(number) {
      const row = await db
        .selectFrom("accounts")
        .selectAll()
        .where("number", "=", number)
        .executeTakeFirst();
      return row && toAccount(row);
    },

    deleteAccount(number) {
      return db.transaction().execute(async (trx) => {
        const deleted = await trx
          .deleteFrom("accounts")
          .where("number", "=", number)
          .returning("email_hmac")
          .executeTakeFirst();
        if (deleted === undefined) return false;
        await trx
          .deleteFrom("email_codes")
          .where("email_hmac", "=", bytes(deleted.email_hmac))
          .execute();
        return true;
      });
    },

    async savePasskey(credentialId, account) {
      // The update changes nothing: it makes `RETURNING` give the row when it's
      // already this account's, and nothing when it's another's.
      const row = await db
        .insertInto("passkeys")
        .values({ credential_id: credentialId, account_number: account })
        .onConflict((conflict) =>
          conflict
            .column("credential_id")
            .doUpdateSet((eb) => ({
              credential_id: eb.ref("excluded.credential_id"),
            }))
            .where("passkeys.account_number", "=", account),
        )
        .returning("account_number")
        .executeTakeFirst();
      return row !== undefined;
    },

    async hasPasskey(credentialId, account) {
      const row = await db
        .selectFrom("passkeys")
        .select("credential_id")
        .where("credential_id", "=", credentialId)
        .where("account_number", "=", account)
        .executeTakeFirst();
      return row !== undefined;
    },

    async deletePasskey(credentialId, account) {
      await db
        .deleteFrom("passkeys")
        .where("credential_id", "=", credentialId)
        .where("account_number", "=", account)
        .execute();
    },

    async countWalletCreation(day, limit) {
      // The insert of the day's first one isn't checked against the limit.
      if (limit <= 0) return undefined;
      const row = await db
        .insertInto("wallet_creations")
        .values({ day, count: 1 })
        .onConflict((conflict) =>
          conflict
            .column("day")
            .doUpdateSet((eb) => ({
              count: eb("wallet_creations.count", "+", 1),
            }))
            .where("wallet_creations.count", "<", limit),
        )
        .returning("count")
        .executeTakeFirst();
      return row?.count;
    },

    async saveChallenge(challenge) {
      await db.insertInto("challenges").values(challenge).execute();
    },

    async hasChallenge(nonceHash, now) {
      const row = await db
        .selectFrom("challenges")
        .select("nonce_hash")
        .where("nonce_hash", "=", nonceHash)
        .where("expires_at", ">", now)
        .executeTakeFirst();
      return row !== undefined;
    },

    async useChallenge(nonceHash, now) {
      const { numDeletedRows } = await db
        .deleteFrom("challenges")
        .where("nonce_hash", "=", nonceHash)
        .where("expires_at", ">", now)
        .executeTakeFirstOrThrow();
      return numDeletedRows > 0n;
    },

    async deleteExpiredChallenges(now) {
      const { numDeletedRows } = await db
        .deleteFrom("challenges")
        .where("expires_at", "<=", now)
        .executeTakeFirstOrThrow();
      return Number(numDeletedRows);
    },

    async findAccountByPasskey(credentialId) {
      const row = await db
        .selectFrom("passkeys")
        .innerJoin("accounts", "accounts.number", "passkeys.account_number")
        .selectAll("accounts")
        .where("passkeys.credential_id", "=", credentialId)
        .executeTakeFirst();
      return row && toAccount(row);
    },

    openSession(session, account) {
      return db.transaction().execute(async (trx) => {
        // Locked first, so two openings of one account take turns instead of
        // each deleting the other's passkey.
        await trx
          .selectFrom("accounts")
          .select("number")
          .where("number", "=", account)
          .forUpdate()
          .executeTakeFirst();
        // Locked too: `deletePasskey` doesn't take the account's lock.
        const passkey = await trx
          .selectFrom("passkeys")
          .select("credential_id")
          .where("credential_id", "=", session.credential_id)
          .where("account_number", "=", account)
          .forKeyShare()
          .executeTakeFirst();
        if (passkey === undefined) return false;
        await trx
          .deleteFrom("passkeys")
          .where("account_number", "=", account)
          .where("credential_id", "!=", session.credential_id)
          .execute();
        await trx.insertInto("sessions").values(session).execute();
        return true;
      });
    },

    async findSession(tokenHash, today) {
      const row = await db
        .selectFrom("sessions")
        .innerJoin(
          "passkeys",
          "passkeys.credential_id",
          "sessions.credential_id",
        )
        .select("passkeys.account_number")
        .where("sessions.token_hash", "=", tokenHash)
        .where("sessions.expires_on", ">=", today)
        .executeTakeFirst();
      return row && toAccountNumber(row.account_number);
    },

    async extendSession(tokenHash, expiresOn) {
      await db
        .updateTable("sessions")
        .set({ expires_on: expiresOn })
        .where("token_hash", "=", tokenHash)
        .where("expires_on", "<", expiresOn)
        .execute();
    },

    async closeSession(tokenHash) {
      await db
        .deleteFrom("sessions")
        .where("token_hash", "=", tokenHash)
        .execute();
    },

    async deleteExpiredSessions(today) {
      const { numDeletedRows } = await db
        .deleteFrom("sessions")
        .where("expires_on", "<", today)
        .executeTakeFirstOrThrow();
      return Number(numDeletedRows);
    },
  };
}
