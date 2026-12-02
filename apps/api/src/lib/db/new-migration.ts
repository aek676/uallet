// Creates an empty migration in `migrations/`, named after the current UTC
// time and what it does: `db:new <what-it-does>`. Loads the env (`.env.schema`)
// before anything reads `ENV`: the logger needs it.
// oxlint-disable-next-line import/no-unassigned-import
import "varlock/auto-load";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { MIGRATIONS_FOLDER, migrationFileName } from "#/lib/db/migrations";
import { log } from "#/lib/logger";

// One line: it goes in a `--` comment, and a newline would end it.
const name = process.argv.slice(2).join(" ").replaceAll(/\s+/g, " ").trim();
const file = migrationFileName(name, Temporal.Now.instant());

if (file === undefined) {
  // Not `name`: pino reads it as the logger's name.
  log.error(
    { description: name },
    "Say what the migration does: aube run db:new --filter api create-charges",
  );
  process.exitCode = 1;
} else {
  const header = [
    `-- ${name}`,
    "-- Forward-only: once applied anywhere, never edit, rename or delete it.",
    "-- Runs in one transaction with the other pending ones (no `CONCURRENTLY`),",
    "-- and fails if it waits more than 5 s for a lock (`lock_timeout`).",
    "",
  ].join("\n");
  // `wx`: never overwrite a migration.
  await writeFile(path.join(MIGRATIONS_FOLDER, file), header, { flag: "wx" });
  log.info({ file: `migrations/${file}` }, "Migration created");
}
