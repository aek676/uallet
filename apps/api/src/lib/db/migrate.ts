// oxlint-disable-next-line import/no-unassigned-import
import "varlock/auto-load";
import { ENV } from "#/config/env";
import { createDatabase } from "#/lib/db/index";
import { migrateToLatest } from "#/lib/db/migrations";
import { log } from "#/lib/logger";

const db = createDatabase(ENV.databaseUrl);
try {
  const { error, results = [] } = await migrateToLatest(db);
  if (error === undefined) {
    for (const { migrationName } of results) {
      log.info({ migration: migrationName }, "Migration applied");
    }
    log.info({ applied: results.length }, "Database up to date");
  } else {
    // Kysely reports the ones before the failure as `Success`, but they ran in
    // the same transaction. Not "nothing was applied": a connection lost while
    // committing fails too, and then the commit may have happened.
    const failed = results.find(({ status }) => status === "Error");
    log.error(
      {
        err: error,
        // `err` leaves it out, and whoever wrote the migration needs it.
        reason: error instanceof Error ? error.message : undefined,
        migration: failed?.migrationName,
      },
      "Migration failed: run db:migrate again to see what's still pending",
    );
    process.exitCode = 1;
  }
} finally {
  await db.destroy();
}
