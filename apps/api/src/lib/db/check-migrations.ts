// Checks this branch's changes to `migrations/` against the branch it will
// merge into (`origin/main`, or the ref given): `db:check`, run by CI on every
// PR. It fails if a migration there changed, or a new one doesn't sort after
// all of them. Loads the env (`.env.schema`) before anything reads `ENV`: the
// logger needs it.
// oxlint-disable-next-line import/no-unassigned-import
import "varlock/auto-load";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import {
  checkMigrationChanges,
  type MigrationChange,
  MIGRATIONS_FOLDER,
} from "#/lib/db/migrations";
import { log } from "#/lib/logger";

const base = process.argv[2] ?? "origin/main";

/** Runs git in `migrations/`: its paths are relative to it. */
async function git(...args: string[]) {
  const { stdout } = await promisify(execFile)("git", args, {
    cwd: MIGRATIONS_FOLDER,
  });
  return stdout.split("\n").filter((line) => line !== "");
}

// The files in `migrations/` on the tip of the base, not where this branch
// started: one merged since must count too.
const onBase = await git("ls-tree", "--name-only", base, "--", ".");
// What this branch changed since it started. Without rename detection, a
// rename is a deletion plus an addition.
const changes = (
  await git(
    "diff",
    "--no-renames",
    "--name-status",
    `${base}...HEAD`,
    "--",
    ".",
  )
).map((line): MigrationChange => {
  const [status = "", file = ""] = line.split("\t");
  return { status, file: path.basename(file) };
});

const problems = checkMigrationChanges(
  onBase.map((file) => path.basename(file)),
  changes,
);
if (problems.length === 0) {
  log.info({ base, changes: changes.length }, "Migrations OK");
} else {
  for (const problem of problems) log.error({ base }, problem);
  process.exitCode = 1;
}
