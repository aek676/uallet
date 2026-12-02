import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { sql } from "kysely";
import {
  type Migration,
  type MigrationProvider,
  type MigrationResultSet,
  Migrator,
} from "kysely/migration";

import type { Db } from "#/lib/db/index";

/** `apps/api/migrations`. */
export const MIGRATIONS_FOLDER = path.join(
  import.meta.dirname,
  "../../../migrations",
);

/** `YYYYMMDDHHMMSS-what-it-does.sql` (UTC): Kysely applies them by name. */
const MIGRATION_FILE =
  /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-[a-z0-9]+(-[a-z0-9]+)*\.sql$/;

export function migrationTimestamp(file: string): Temporal.Instant | undefined {
  const parts = MIGRATION_FILE.exec(file)?.slice(1, 7).map(Number);
  if (parts === undefined) return undefined;
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] =
    parts;
  try {
    return Temporal.PlainDateTime.from(
      { year, month, day, hour, minute, second },
      { overflow: "reject" },
    )
      .toZonedDateTime("UTC")
      .toInstant();
  } catch {
    return undefined;
  }
}

/**
 * The file name of a new migration written at `now`:
 * `migrationFileName("Create charges", now)` is
 * `20261202143005-create-charges.sql`. `undefined` if `name` has no letter or
 * digit to name it with.
 */
export function migrationFileName(
  name: string,
  now: Temporal.Instant,
): string | undefined {
  const slug = name
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replaceAll(/^-|-$/g, "");
  if (slug === "") return undefined;
  // `2026-12-02T14:30:05Z` -> `20261202143005`
  const timestamp = now
    .toString({ smallestUnit: "second" })
    .replaceAll(/\D/g, "");
  return `${timestamp}-${slug}.sql`;
}

export interface MigrationChange {
  status: string;
  file: string;
}

export function checkMigrationChanges(
  onBase: string[],
  changes: MigrationChange[],
): string[] {
  const latest = onBase
    .filter((file) => file.endsWith(".sql"))
    .toSorted()
    .at(-1);
  return changes
    .filter(({ file }) => file.endsWith(".sql"))
    .flatMap(({ status, file }) => {
      if (status !== "A") {
        return [
          `${file}: changed (${status}) a migration that may be applied. Add a new one instead.`,
        ];
      }
      // By timestamp, not by name: one written in the same second elsewhere
      // sorts after it by name, but Kysely refuses two with one timestamp.
      if (latest !== undefined && file.slice(0, 14) <= latest.slice(0, 14)) {
        return [
          `${file}: isn't newer than ${latest}, the latest on the base. Give it a new timestamp: aube run db:new --filter api <what-it-does>, then move its SQL there.`,
        ];
      }
      return [];
    });
}

function checkMigrationFiles(files: string[]) {
  const invalid = files.find((file) => migrationTimestamp(file) === undefined);
  if (invalid !== undefined) {
    throw new Error(
      `Invalid migration name "${invalid}": use YYYYMMDDHHMMSS-what-it-does.sql, the UTC time it was written (aube run db:new --filter api <what-it-does>)`,
    );
  }
  const seen = new Map<string, string>();
  for (const file of files) {
    const timestamp = file.slice(0, 14);
    const other = seen.get(timestamp);
    if (other !== undefined) {
      throw new Error(
        `Migrations "${other}" and "${file}" share a timestamp: give one a new one`,
      );
    }
    seen.set(timestamp, file);
  }
}

export interface MigrationOptions {
  /** The folder of the `.sql` files. Default: `migrations/`. */
  folder?: string;
  /**
   * How long a migration waits for a lock before it fails, e.g. `"5s"`
   * (Postgres' `lock_timeout`). Default: 5 seconds.
   */
  lockTimeout?: string;
}

/**
 * Waiting longer for a table's lock means queueing every query that comes
 * after on it: better to fail and migrate again.
 */
const LOCK_TIMEOUT = "5s";

/**
 * The `.sql` files of a folder as forward-only migrations: each file runs
 * whole, as written, and there is no `down`. Before each one, `lock_timeout`
 * is set again for the transaction, so a file that changes it doesn't change
 * the next one's.
 */
export function sqlMigrations({
  folder = MIGRATIONS_FOLDER,
  lockTimeout = LOCK_TIMEOUT,
}: MigrationOptions = {}): MigrationProvider {
  return {
    async getMigrations() {
      const files = (await readdir(folder))
        .filter((file) => file.endsWith(".sql"))
        .toSorted();
      checkMigrationFiles(files);
      const migrations = await Promise.all(
        files.map(async (file): Promise<[string, Migration]> => {
          const statements = await readFile(path.join(folder, file), "utf8");
          return [
            path.basename(file, ".sql"),
            {
              async up(db) {
                // `SET LOCAL`, but with the value as a parameter.
                await sql`
                  SELECT
                    set_config('lock_timeout', ${lockTimeout}, TRUE)
                `.execute(db);
                await sql.raw(statements).execute(db);
              },
            },
          ];
        }),
      );
      return Object.fromEntries(migrations);
    },
  };
}

export function migrateToLatest(
  db: Db,
  options: MigrationOptions = {},
): Promise<MigrationResultSet> {
  return new Migrator({
    db,
    provider: sqlMigrations(options),
  }).migrateToLatest();
}
