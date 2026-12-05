import { address } from "@solana/kit";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";

import type { Db } from "#/lib/db/index";
import { migrateToLatest } from "#/lib/db/migrations";
import { createChargesRepository } from "#/routes/charges/repository";
import { chargesRepositoryContract } from "#/routes/charges/testing/repository-contract";
import { createTestDatabase } from "#test/database";

const databases: Db[] = [];

async function migratedDatabase(): Promise<Db> {
  const db = await createTestDatabase();
  databases.push(db);
  const { error } = await migrateToLatest(db);
  if (error !== undefined) {
    throw new Error("Couldn't migrate the test database", { cause: error });
  }
  return db;
}

afterEach(async () => {
  await Promise.all(databases.splice(0).map((db) => db.destroy()));
});

describe("the Postgres charges repository", () => {
  chargesRepositoryContract(async () => {
    const db = await migratedDatabase();
    return { repository: createChargesRepository(db) };
  });
});

// What only the database checks: a row the code would never write.
describe("the charges table", () => {
  let db: Db;

  beforeEach(async () => {
    db = await migratedDatabase();
  });

  function insert(row: Record<string, unknown>) {
    const values = {
      reference: createReference(),
      merchant: address("xUo5vVMjVwiEGZurUHqbX27PXFjiSaKqKQ5rj8d52Ct"),
      amount: 1_200_000n,
      mint: PAYMENT_TOKEN.mint,
      message: null,
      status: "pending",
      created_at: new Date("2026-12-02T12:00:00Z"),
      expires_at: new Date("2026-12-02T12:15:00Z"),
      paid_signature: null,
      paid_at: null,
      ...row,
    };
    const columns = Object.keys(values);
    return sql`
      INSERT INTO
        charges (${sql.join(columns.map((column) => sql.id(column)))})
      VALUES
        (${sql.join(Object.values(values))})
    `.execute(db);
  }

  it("takes a valid row", async () => {
    await expect(insert({})).resolves.toBeDefined();
  });

  it.each([
    ["a zero amount", { amount: 0n }],
    ["a negative amount", { amount: -1n }],
    ["an empty concept", { message: "" }],
    ["an unknown status", { status: "expired" }],
    [
      "an expiry before its creation",
      { expires_at: new Date("2026-12-02T11:59:59Z") },
    ],
    ["a paid charge without a signature", { status: "paid" }],
    [
      "a signature on a pending charge",
      { paid_signature: "sig", paid_at: new Date("2026-12-02T12:01:00Z") },
    ],
    [
      "a payment time without a signature",
      { paid_at: new Date("2026-12-02T12:01:00Z") },
    ],
  ])("refuses %s", async (_, row) => {
    await expect(insert(row)).rejects.toThrow(/violates check constraint/);
  });

  const paid = {
    status: "paid",
    paid_signature: "sig",
    paid_at: new Date("2026-12-02T12:01:00Z"),
  };

  it("refuses two paid charges with the same signature for one merchant and mint", async () => {
    await insert(paid);
    await expect(insert(paid)).rejects.toThrow(/violates unique constraint/);
  });

  it("takes two paid charges with the same signature for different merchants", async () => {
    await insert(paid);
    await expect(
      insert({
        ...paid,
        merchant: address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99"),
      }),
    ).resolves.toBeDefined();
  });
});
