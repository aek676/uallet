import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Db } from "#/lib/db/index";
import { MIGRATIONS_FOLDER, migrateToLatest } from "#/lib/db/migrations";
import { createTestDatabase } from "#/lib/testing/test-database";

let db: Db;
const folders: string[] = [];

async function committedFiles() {
  return (await readdir(MIGRATIONS_FOLDER))
    .filter((file) => file.endsWith(".sql"))
    .toSorted();
}

/**
 * A folder with the committed migrations, empty (the first test applies
 * them: Kysely refuses to go on if one is missing), and then `files`. Their
 * timestamps are far in the future, so they sort after any committed one.
 */
async function folderWith(files: Record<string, string>) {
  const folder = await mkdtemp(path.join(tmpdir(), "migrations-"));
  folders.push(folder);
  const committed = await committedFiles();
  await Promise.all(
    [
      ...committed.map((file): [string, string] => [file, ""]),
      ...Object.entries(files),
    ].map(([file, statements]) =>
      writeFile(path.join(folder, file), statements),
    ),
  );
  return folder;
}

async function tables() {
  const { rows } = await sql<{ name: string }>`
    select table_name as name from information_schema.tables
    where table_schema = 'public' and table_name not like 'kysely_%'
    order by table_name
  `.execute(db);
  return rows.map((row) => row.name);
}

beforeAll(async () => {
  db = await createTestDatabase();
});

afterAll(async () => {
  await db.destroy();
  await Promise.all(folders.map((folder) => rm(folder, { recursive: true })));
});

describe("the committed migrations", () => {
  it("apply to an empty database, in order, and then there is nothing to do", async () => {
    const files = await committedFiles();

    const first = await migrateToLatest(db);
    expect(first.error).toBeUndefined();
    expect(first.results).toStrictEqual(
      files.map((file) => ({
        migrationName: path.basename(file, ".sql"),
        direction: "Up",
        status: "Success",
      })),
    );

    const second = await migrateToLatest(db);
    expect(second).toStrictEqual({ results: [] });
  });
});

describe("a migration file", () => {
  it("runs all its statements", async () => {
    const folder = await folderWith({
      "29990101000001-two-tables.sql": `
        create table one (id int8 primary key);
        -- a comment between statements; and a semicolon in it
        create table two (id int8 primary key references one (id));
      `,
    });
    const { error } = await migrateToLatest(db, folder);
    expect(error).toBeUndefined();
    expect(await tables()).toStrictEqual(["one", "two"]);
  });

  it("applies nothing when a statement fails", async () => {
    const folder = await folderWith({
      "29990101000001-two-tables.sql": "-- applied by the previous test\n",
      "29990101000002-fine.sql": "create table three (id int8 primary key);",
      "29990101000003-broken.sql":
        "create table four (id int8 primary key); select 1 / 0;",
    });
    const { error, results } = await migrateToLatest(db, folder);
    expect(error).toBeInstanceOf(Error);
    expect(results?.map((result) => result.status)).toStrictEqual([
      "Success",
      "Error",
    ]);
    expect(await tables()).toStrictEqual(["one", "two"]);
  });
});

describe("int8", () => {
  it("is read and written as bigint, beyond what a number holds", async () => {
    const amount = 9_007_199_254_740_993n;
    const { rows } = await sql<{ amount: bigint }>`
      select ${amount}::int8 as amount
    `.execute(db);
    expect(rows).toStrictEqual([{ amount }]);
  });
});
