import { sql } from "kysely";
import { beforeEach, describe, expect, it } from "vitest";

import { newAccountNumber } from "#/lib/account-number";
import type { Db } from "#/lib/db/index";
import { createAccountsRepository } from "#/routes/accounts/repository";
import { accountsRepositoryContract } from "#/routes/accounts/testing/repository-contract";
import { createMigratedTestDatabase } from "#test/database";

describe("the Postgres accounts repository", () => {
  accountsRepositoryContract(async () => {
    const db = await createMigratedTestDatabase();
    return { repository: createAccountsRepository(db) };
  });

  it("reads back the day an account was created as text, not a Date", async () => {
    const db = await createMigratedTestDatabase();
    const repository = createAccountsRepository(db);
    const email = new Uint8Array(32).fill(1);
    await repository.findOrCreateAccount({
      number: newAccountNumber(),
      wallet_number: 1,
      email_hmac: email,
      email_encrypted: new Uint8Array(40),
      created_on: "2026-12-20",
    });

    await expect(repository.findAccountByEmail(email)).resolves.toMatchObject({
      created_on: "2026-12-20",
    });
  });
});

// What only the database checks: a row the code would never write.
describe("the accounts tables", () => {
  let db: Db;

  beforeEach(async () => {
    db = await createMigratedTestDatabase();
  });

  function insert(table: string, values: Record<string, unknown>) {
    return sql`
      INSERT INTO
        ${sql.table(table)} (${sql.join(Object.keys(values).map((column) => sql.id(column)))})
      VALUES
        (${sql.join(Object.values(values))})
    `.execute(db);
  }

  const account = (row: Record<string, unknown> = {}) =>
    insert("accounts", {
      number: newAccountNumber(),
      wallet_number: 1,
      email_hmac: new Uint8Array(32).fill(1),
      email_encrypted: new Uint8Array(30),
      created_on: "2026-12-20",
      ...row,
    });

  const code = (row: Record<string, unknown> = {}) =>
    insert("email_codes", {
      email_hmac: new Uint8Array(32).fill(1),
      code_hash: new Uint8Array(32).fill(2),
      attempts: 0,
      expires_at: new Date("2026-12-20T12:10:00Z"),
      ...row,
    });

  const passkey = (row: Record<string, unknown>) =>
    insert("passkeys", { credential_id: new Uint8Array(20), ...row });

  const walletCreations = (row: Record<string, unknown> = {}) =>
    insert("wallet_creations", { day: "2026-12-20", count: 1, ...row });

  const session = (row: Record<string, unknown> = {}) =>
    insert("sessions", {
      token_hash: new Uint8Array(32).fill(3),
      credential_id: new Uint8Array(20),
      expires_on: "2026-12-20",
      ...row,
    });

  const challenge = (row: Record<string, unknown> = {}) =>
    insert("challenges", {
      nonce_hash: new Uint8Array(32).fill(4),
      expires_at: new Date("2026-12-20T12:05:00Z"),
      ...row,
    });

  it("takes valid rows", async () => {
    const number = newAccountNumber();

    await expect(account({ number })).resolves.toBeDefined();
    await expect(code()).resolves.toBeDefined();
    await expect(passkey({ account_number: number })).resolves.toBeDefined();
    await expect(
      passkey({
        credential_id: new Uint8Array(1023),
        account_number: number,
      }),
    ).resolves.toBeDefined();
    await expect(walletCreations()).resolves.toBeDefined();
    await expect(session()).resolves.toBeDefined();
    await expect(challenge()).resolves.toBeDefined();
  });

  it.each([
    ["no bytes", 0],
    ["more than 1023 bytes", 1024],
  ])("refuses a credential id of %s", async (_, length) => {
    const number = newAccountNumber();
    await account({ number });

    await expect(
      passkey({
        credential_id: new Uint8Array(length),
        account_number: number,
      }),
    ).rejects.toThrow(/violates check constraint/);
  });

  it("deletes an account's passkeys with it", async () => {
    const number = newAccountNumber();
    await account({ number });
    await passkey({ account_number: number });

    await db.deleteFrom("accounts").where("number", "=", number).execute();

    await expect(
      db.selectFrom("passkeys").selectAll().execute(),
    ).resolves.toEqual([]);
  });

  it("deletes an account's sessions with it", async () => {
    const number = newAccountNumber();
    await account({ number });
    await passkey({ account_number: number });
    await session();

    await db.deleteFrom("accounts").where("number", "=", number).execute();

    await expect(
      db.selectFrom("sessions").selectAll().execute(),
    ).resolves.toEqual([]);
  });

  it.each([31, 33])("refuses a token hash of %i bytes", async (length) => {
    const number = newAccountNumber();
    await account({ number });
    await passkey({ account_number: number });

    await expect(
      session({ token_hash: new Uint8Array(length) }),
    ).rejects.toThrow(/violates check constraint/);
  });

  it("refuses a session for a passkey that doesn't exist", async () => {
    await expect(session()).rejects.toThrow(/violates foreign key constraint/);
  });

  it.each([31, 33])("refuses a nonce hash of %i bytes", async (length) => {
    await expect(
      challenge({ nonce_hash: new Uint8Array(length) }),
    ).rejects.toThrow(/violates check constraint/);
  });

  it("refuses a day with no wallet creations", async () => {
    await expect(walletCreations({ count: 0 })).rejects.toThrow(
      /violates check constraint/,
    );
  });

  it.each([
    ["wallet number 0", { wallet_number: 0 }],
    ["an email HMAC that isn't 32 bytes", { email_hmac: new Uint8Array(31) }],
    [
      "an encrypted email too short to be one",
      { email_encrypted: new Uint8Array(29) },
    ],
  ])("refuses an account with %s", async (_, row) => {
    await expect(account(row)).rejects.toThrow(/violates check constraint/);
  });

  it("refuses two accounts with the same email", async () => {
    await account();

    await expect(account()).rejects.toThrow(/violates unique constraint/);
  });

  it("refuses an account number that isn't a UUID", async () => {
    await expect(account({ number: "1" })).rejects.toThrow(/uuid/);
  });

  it.each([
    ["an email HMAC that isn't 32 bytes", { email_hmac: new Uint8Array(33) }],
    ["a code hash that isn't 32 bytes", { code_hash: new Uint8Array(6) }],
    ["negative attempts", { attempts: -1 }],
  ])("refuses a code with %s", async (_, row) => {
    await expect(code(row)).rejects.toThrow(/violates check constraint/);
  });

  it("keeps one code per email", async () => {
    await code();

    await expect(code()).rejects.toThrow(/violates unique constraint/);
  });
});
