import type { Selectable } from "kysely";

import { type AccountNumber, isAccountNumber } from "#/lib/account-number";
import type { Db } from "#/lib/db/index";
import type { AccountsTable } from "#/lib/db/schema";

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
};

/** `pg` reads `bytea` as a `Buffer`: a plain `Uint8Array`, as it was written. */
function bytes(buffer: Uint8Array): Uint8Array {
  return new Uint8Array(buffer);
}

function toAccount(row: Selectable<AccountsTable>): StoredAccount {
  // Postgres gives a `uuid` back lowercase, as `newAccountNumber` wrote it.
  if (!isAccountNumber(row.number)) {
    throw new Error("An account number isn't a lowercase UUID");
  }
  return {
    number: row.number,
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
  };
}
