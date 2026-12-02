import { Kysely, PostgresDialect } from "kysely";
import { Pool, types } from "pg";

import type { Database } from "#/lib/db/schema";
import { log } from "#/lib/logger";

export type Db = Kysely<Database>;

type GetTypeParser = typeof types.getTypeParser;

/**
 * pg's parsers, except for `int8`: a `bigint`, not pg's string. Amounts are
 * base units.
 */
function getTypeParser(...[oid, format]: Parameters<GetTypeParser>): unknown {
  return oid === types.builtins.INT8
    ? BigInt
    : types.getTypeParser(oid, format);
}

export function createDatabase(url: string): Db {
  const pool = new Pool({ connectionString: url, types: { getTypeParser } });
  pool.on("error", (err) => {
    log.error({ err }, "Idle database connection failed");
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
