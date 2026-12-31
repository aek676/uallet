import { Kysely, PostgresDialect } from "kysely";
import { Pool, types } from "pg";

import type { Database } from "#/lib/db/schema";
import { log } from "#/lib/logger";

export type Db = Kysely<Database>;

type GetTypeParser = typeof types.getTypeParser;

/**
 * pg's parsers, except for `int8`, a `bigint` and not pg's string (amounts are
 * base units), and `date`, the text as it is: pg's `Date` is midnight in the
 * process' time zone, which moves the day.
 */
function getTypeParser(...[oid, format]: Parameters<GetTypeParser>): unknown {
  if (oid === types.builtins.INT8) return BigInt;
  if (oid === types.builtins.DATE) return String;
  return types.getTypeParser(oid, format);
}

export function createDatabase(url: string): Db {
  const pool = new Pool({ connectionString: url, types: { getTypeParser } });
  pool.on("error", (err) => {
    log.error({ err }, "Idle database connection failed");
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
