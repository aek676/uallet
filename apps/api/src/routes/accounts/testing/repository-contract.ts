import { beforeEach, describe, expect, it } from "vitest";

import { type AccountNumber, newAccountNumber } from "#/lib/account-number";
import type {
  AccountsRepository,
  NewEmailCode,
  StoredAccount,
} from "#/routes/accounts/repository";

export type AccountsRepositoryFixture = {
  repository: AccountsRepository;
};

const EMAIL = new Uint8Array(32).fill(1);
const OTHER_EMAIL = new Uint8Array(32).fill(2);
const HASH = new Uint8Array(32).fill(3);
const OTHER_HASH = new Uint8Array(32).fill(4);
const EXPIRES_AT = new Date("2026-12-20T12:10:00.000Z");
const BEFORE_EXPIRY = new Date("2026-12-20T12:09:59.999Z");
const MAX_CHECKS = 5;
const CREDENTIAL = new Uint8Array(20).fill(6);
const OTHER_CREDENTIAL = new Uint8Array(20).fill(7);
const DAY = "2026-12-20";
const NEXT_DAY = "2026-12-21";

function newCode(overrides: Partial<NewEmailCode> = {}): NewEmailCode {
  return {
    email_hmac: EMAIL,
    code_hash: HASH,
    expires_at: EXPIRES_AT,
    ...overrides,
  };
}

function newAccount(overrides: Partial<StoredAccount> = {}): StoredAccount {
  return {
    number: newAccountNumber(),
    wallet_number: 1,
    email_hmac: EMAIL,
    email_encrypted: new Uint8Array(40).fill(5),
    created_on: "2026-12-20",
    ...overrides,
  };
}

/**
 * What every `AccountsRepository` must do. Called inside a `describe`, with a
 * fresh, empty repository per test.
 */
export function accountsRepositoryContract(
  setup: () => Promise<AccountsRepositoryFixture>,
): void {
  let repository: AccountsRepository;

  beforeEach(async () => {
    ({ repository } = await setup());
  });

  describe("email codes", () => {
    it("spends a check of a saved code and gives its hash", async () => {
      await repository.saveCode(newCode());

      await expect(
        repository.spendCodeCheck(EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
      ).resolves.toEqual({ code_hash: HASH, attempts: 1 });
    });

    it("finds no code for another email", async () => {
      await repository.saveCode(newCode());

      await expect(
        repository.spendCodeCheck(OTHER_EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
      ).resolves.toBeUndefined();
      await expect(
        repository.codeState(OTHER_EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
      ).resolves.toBe("missing");
    });

    it("spends no check of an expired code", async () => {
      await repository.saveCode(newCode());

      await expect(
        repository.spendCodeCheck(EMAIL, EXPIRES_AT, MAX_CHECKS),
      ).resolves.toBeUndefined();
      await expect(
        repository.codeState(EMAIL, EXPIRES_AT, MAX_CHECKS),
      ).resolves.toBe("missing");
    });

    it("spends at most the maximum of checks", async () => {
      await repository.saveCode(newCode());
      for (let check = 1; check <= MAX_CHECKS; check++) {
        // oxlint-disable-next-line no-await-in-loop -- each check counts the one before
        await expect(
          repository.spendCodeCheck(EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
        ).resolves.toMatchObject({ attempts: check });
      }

      await expect(
        repository.spendCodeCheck(EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
      ).resolves.toBeUndefined();
      await expect(
        repository.codeState(EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
      ).resolves.toBe("out_of_checks");
    });

    it("gives the last check to only one of two at once", async () => {
      await repository.saveCode(newCode());
      for (let check = 1; check < MAX_CHECKS; check++) {
        // oxlint-disable-next-line no-await-in-loop -- each check counts the one before
        await repository.spendCodeCheck(EMAIL, BEFORE_EXPIRY, MAX_CHECKS);
      }

      const results = await Promise.all([
        repository.spendCodeCheck(EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
        repository.spendCodeCheck(EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
      ]);

      expect(results.filter((result) => result !== undefined)).toHaveLength(1);
    });

    it("replaces the earlier code, and its checks, with a new one", async () => {
      await repository.saveCode(newCode());
      await repository.spendCodeCheck(EMAIL, BEFORE_EXPIRY, MAX_CHECKS);
      await repository.saveCode(newCode({ code_hash: OTHER_HASH }));

      await expect(
        repository.spendCodeCheck(EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
      ).resolves.toEqual({ code_hash: OTHER_HASH, attempts: 1 });
    });

    it("uses a code once", async () => {
      await repository.saveCode(newCode());

      await expect(repository.useCode(EMAIL, HASH)).resolves.toBe(true);
      await expect(repository.useCode(EMAIL, HASH)).resolves.toBe(false);
      await expect(
        repository.spendCodeCheck(EMAIL, BEFORE_EXPIRY, MAX_CHECKS),
      ).resolves.toBeUndefined();
    });

    it("lets one of two right guesses at once use the code", async () => {
      await repository.saveCode(newCode());

      const used = await Promise.all([
        repository.useCode(EMAIL, HASH),
        repository.useCode(EMAIL, HASH),
      ]);

      expect(used.filter(Boolean)).toHaveLength(1);
    });

    it("doesn't use a code that was replaced", async () => {
      await repository.saveCode(newCode());
      await repository.saveCode(newCode({ code_hash: OTHER_HASH }));

      await expect(repository.useCode(EMAIL, HASH)).resolves.toBe(false);
      await expect(repository.useCode(EMAIL, OTHER_HASH)).resolves.toBe(true);
    });

    it("deletes only the expired codes", async () => {
      await repository.saveCode(newCode());
      await repository.saveCode(
        newCode({
          email_hmac: OTHER_EMAIL,
          expires_at: new Date("2026-12-20T12:20:00.000Z"),
        }),
      );

      await expect(repository.deleteExpiredCodes(EXPIRES_AT)).resolves.toBe(1);
      await expect(repository.useCode(EMAIL, HASH)).resolves.toBe(false);
      await expect(repository.useCode(OTHER_EMAIL, HASH)).resolves.toBe(true);
    });
  });

  describe("accounts", () => {
    it("creates an account and finds it by its email", async () => {
      const account = newAccount();

      await expect(repository.findOrCreateAccount(account)).resolves.toEqual({
        account,
        created: true,
      });
      await expect(repository.findAccountByEmail(EMAIL)).resolves.toEqual(
        account,
      );
    });

    it("finds an account by its number", async () => {
      const account = newAccount();
      await repository.findOrCreateAccount(account);

      await expect(repository.findAccount(account.number)).resolves.toEqual(
        account,
      );
      await expect(
        repository.findAccount(newAccountNumber()),
      ).resolves.toBeUndefined();
    });

    it("finds no account for an unknown email", async () => {
      await repository.findOrCreateAccount(newAccount());

      await expect(
        repository.findAccountByEmail(OTHER_EMAIL),
      ).resolves.toBeUndefined();
    });

    it("never creates a second account for an email", async () => {
      const first = newAccount();
      await repository.findOrCreateAccount(first);

      await expect(
        repository.findOrCreateAccount(newAccount()),
      ).resolves.toEqual({ account: first, created: false });
    });

    it("ends with one account when two are created at once", async () => {
      const results = await Promise.all([
        repository.findOrCreateAccount(newAccount()),
        repository.findOrCreateAccount(newAccount()),
      ]);

      expect(results.filter((result) => result.created)).toHaveLength(1);
      expect(results[0].account).toEqual(results[1].account);
    });

    it("refuses two accounts with the same number", async () => {
      const account = newAccount();
      await repository.findOrCreateAccount(account);

      await expect(
        repository.findOrCreateAccount(
          newAccount({ number: account.number, email_hmac: OTHER_EMAIL }),
        ),
      ).rejects.toThrow(/duplicate/i);
    });
  });

  describe("passkeys", () => {
    // The repository reads no passkeys: saving one for another account says
    // whether it's still there (`false`) or free (`true`).
    let account: AccountNumber;
    let other: AccountNumber;

    beforeEach(async () => {
      account = newAccountNumber();
      other = newAccountNumber();
      await repository.findOrCreateAccount(newAccount({ number: account }));
      await repository.findOrCreateAccount(
        newAccount({ number: other, email_hmac: OTHER_EMAIL }),
      );
    });

    it("saves a passkey, and again for the same account", async () => {
      await expect(repository.savePasskey(CREDENTIAL, account)).resolves.toBe(
        true,
      );
      await expect(repository.savePasskey(CREDENTIAL, account)).resolves.toBe(
        true,
      );
    });

    it("tells whose a passkey is", async () => {
      await repository.savePasskey(CREDENTIAL, account);

      await expect(repository.hasPasskey(CREDENTIAL, account)).resolves.toBe(
        true,
      );
      await expect(repository.hasPasskey(CREDENTIAL, other)).resolves.toBe(
        false,
      );
      await expect(
        repository.hasPasskey(OTHER_CREDENTIAL, account),
      ).resolves.toBe(false);
    });

    it("never moves a passkey to another account", async () => {
      await repository.savePasskey(CREDENTIAL, account);

      await expect(repository.savePasskey(CREDENTIAL, other)).resolves.toBe(
        false,
      );
      await expect(repository.savePasskey(CREDENTIAL, account)).resolves.toBe(
        true,
      );
    });

    it("gives a passkey to only one of two accounts at once", async () => {
      const saved = await Promise.all([
        repository.savePasskey(CREDENTIAL, account),
        repository.savePasskey(CREDENTIAL, other),
      ]);

      expect(saved.filter(Boolean)).toHaveLength(1);
    });

    it("takes the same passkey twice at once from one account", async () => {
      await expect(
        Promise.all([
          repository.savePasskey(CREDENTIAL, account),
          repository.savePasskey(CREDENTIAL, account),
        ]),
      ).resolves.toEqual([true, true]);
    });

    it("refuses a passkey for an account that doesn't exist", async () => {
      await expect(
        repository.savePasskey(CREDENTIAL, newAccountNumber()),
      ).rejects.toThrow(/foreign key/i);
    });

    it("keeps only one of the account's passkeys, and others' too", async () => {
      const extra = new Uint8Array(20).fill(8);
      await repository.savePasskey(CREDENTIAL, account);
      await repository.savePasskey(extra, account);
      await repository.savePasskey(OTHER_CREDENTIAL, other);

      await repository.keepOnlyPasskey(CREDENTIAL, account);

      // Deleted: free for another account.
      await expect(repository.savePasskey(extra, other)).resolves.toBe(true);
      await expect(repository.savePasskey(CREDENTIAL, other)).resolves.toBe(
        false,
      );
      await expect(
        repository.savePasskey(OTHER_CREDENTIAL, account),
      ).resolves.toBe(false);
    });

    it("deletes a passkey", async () => {
      await repository.savePasskey(CREDENTIAL, account);

      await repository.deletePasskey(CREDENTIAL, account);

      await expect(repository.savePasskey(CREDENTIAL, other)).resolves.toBe(
        true,
      );
    });

    it("doesn't delete another account's passkey", async () => {
      await repository.savePasskey(CREDENTIAL, account);

      await repository.deletePasskey(CREDENTIAL, other);

      await expect(repository.savePasskey(CREDENTIAL, other)).resolves.toBe(
        false,
      );
    });
  });

  describe("wallet creations", () => {
    it("counts up to the limit, and no further", async () => {
      await expect(repository.countWalletCreation(DAY, 2)).resolves.toBe(1);
      await expect(repository.countWalletCreation(DAY, 2)).resolves.toBe(2);
      await expect(
        repository.countWalletCreation(DAY, 2),
      ).resolves.toBeUndefined();
      // The refused one wasn't counted.
      await expect(repository.countWalletCreation(DAY, 3)).resolves.toBe(3);
    });

    it.each([0, -1])("counts nothing with a limit of %i", async (limit) => {
      await expect(
        repository.countWalletCreation(DAY, limit),
      ).resolves.toBeUndefined();
      await expect(repository.countWalletCreation(DAY, 1)).resolves.toBe(1);
    });

    it("never passes the limit with many at once", async () => {
      const counts = await Promise.all(
        Array.from({ length: 20 }, () =>
          repository.countWalletCreation(DAY, 5),
        ),
      );

      expect(
        counts.filter((count) => count !== undefined).toSorted((a, b) => a - b),
      ).toEqual([1, 2, 3, 4, 5]);
    });

    it("counts each day on its own", async () => {
      await repository.countWalletCreation(DAY, 1);

      await expect(repository.countWalletCreation(NEXT_DAY, 1)).resolves.toBe(
        1,
      );
      await expect(
        repository.countWalletCreation(DAY, 1),
      ).resolves.toBeUndefined();
    });
  });
}
