import { randomBytes } from "node:crypto";

import { sql } from "kysely";
import { inject } from "vitest";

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
  return createDatabase(url.href);
}
