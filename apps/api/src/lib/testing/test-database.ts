import { sql } from "kysely";

import { ENV } from "#/config/env";
import { createDatabase, type Db } from "#/lib/db/index";

/**
 * A new, empty database for an integration test file: drops the one
 * `DATABASE_URL` names (`.env.test`) and creates it again. Destroy it in
 * `afterAll`.
 */
export async function createTestDatabase(): Promise<Db> {
  const url = new URL(ENV.databaseUrl);
  const name = url.pathname.slice(1);
  if (!name.endsWith("_test")) {
    throw new Error(`Refusing to drop "${name}": not a test database`);
  }
  // `postgres` always exists: a database can't drop itself.
  url.pathname = "/postgres";
  const admin = createDatabase(url.href);
  try {
    await sql`drop database if exists ${sql.id(name)} with (force)`.execute(
      admin,
    );
    await sql`create database ${sql.id(name)}`.execute(admin);
  } finally {
    await admin.destroy();
  }
  return createDatabase(ENV.databaseUrl);
}
