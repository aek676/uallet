// oxlint-disable-next-line import/no-unassigned-import
import "varlock/auto-load";
import { ENV } from "#/config/env";
import { createDatabase } from "#/lib/db/index";
import { migrateToLatest } from "#/lib/db/migrations";
import { log } from "#/lib/logger";

const db = createDatabase(ENV.databaseUrl);
try {
  const { error, results = [] } = await migrateToLatest(db);
  for (const { migrationName, status } of results) {
    log.info({ migration: migrationName, status }, "Migration");
  }
  if (error === undefined) {
    log.info({ applied: results.length }, "Database up to date");
  } else {
    log.error({ err: error }, "Migration failed: nothing was applied");
    process.exitCode = 1;
  }
} finally {
  await db.destroy();
}
