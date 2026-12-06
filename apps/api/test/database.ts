import { randomBytes } from "node:crypto";

import { sql } from "kysely";
import { inject, onTestFinished } from "vitest";

import { createDatabase, type Db } from "#/lib/db/index";

export async function createTestDatabase(): Promise<Db> {
  const url = new URL(inject("databaseUrl"));
  const name = `test_${randomBytes(8).toString("hex")}`;
  const admin = createDatabase(url.href);
  try {
    await sql`
      CREATE DATABASE ${sql.id(name)}
    `.execute(admin);
  } finally {
    await admin.destroy();
  }
  url.pathname = `/${name}`;
  const db = createDatabase(url.href);
  onTestFinished(async () => {
    await db.destroy();
    await dropDatabase(name);
  });
  return db;
}

async function dropDatabase(name: string): Promise<void> {
  const admin = createDatabase(inject("databaseUrl"));
  try {
    await sql`
      DROP DATABASE IF EXISTS ${sql.id(name)}
      WITH
        (FORCE)
    `.execute(admin);
  } finally {
    await admin.destroy();
  }
}
