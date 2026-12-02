import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { sql } from "kysely";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Db } from "#/lib/db/index";
import { MIGRATIONS_FOLDER, migrateToLatest } from "#/lib/db/migrations";
import { createTestDatabase } from "#test/database";

let db: Db;
const folders: string[] = [];

async function committedFiles() {
  return (await readdir(MIGRATIONS_FOLDER))
    .filter((file) => file.endsWith(".sql"))
    .toSorted();
}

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
    SELECT
      table_name AS name
    FROM
      information_schema.tables
    WHERE
      table_schema = 'public'
      AND table_name NOT LIKE 'kysely_%'
    ORDER BY
      table_name
  `.execute(db);
  return rows.map((row) => row.name);
}

// A new, empty database for each test: none depends on what another applied.
beforeEach(async () => {
  db = await createTestDatabase();
});

afterEach(async () => {
  await db.destroy();
});

afterAll(async () => {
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
        CREATE TABLE one (id INT8 PRIMARY KEY);
        -- a comment between statements; and a semicolon in it
        CREATE TABLE two (id INT8 PRIMARY KEY REFERENCES one (id));
      `,
    });
    const { error } = await migrateToLatest(db, { folder });
    expect(error).toBeUndefined();
    expect(await tables()).toStrictEqual(["one", "two"]);
  });

  it("applies nothing when a statement fails", async () => {
    const applied = {
      "29990101000001-one.sql": "CREATE TABLE one (id INT8 PRIMARY KEY);",
    };
    const before = await migrateToLatest(db, {
      folder: await folderWith(applied),
    });
    expect(before.error).toBeUndefined();

    const folder = await folderWith({
      ...applied,
      "29990101000002-fine.sql": "CREATE TABLE two (id INT8 PRIMARY KEY);",
      "29990101000003-broken.sql":
        "CREATE TABLE three (id INT8 PRIMARY KEY); SELECT 1 / 0;",
    });
    const { error, results } = await migrateToLatest(db, { folder });
    expect(error).toBeInstanceOf(Error);
    expect(results?.map((result) => result.status)).toStrictEqual([
      "Success",
      "Error",
    ]);
    expect(await tables()).toStrictEqual(["one"]);
  });
});

describe("lock_timeout", () => {
  it("is set again before each file, whatever the one before set", async () => {
    const folder = await folderWith({
      "29990101000001-wait-longer.sql": "SET LOCAL lock_timeout = '1h';",
      "29990101000002-record-it.sql":
        "CREATE TABLE lock_timeouts AS SELECT current_setting('lock_timeout') AS value;",
    });
    const { error } = await migrateToLatest(db, {
      folder,
      lockTimeout: "100ms",
    });
    expect(error).toBeUndefined();
    const { rows } = await sql<{ value: string }>`
      SELECT
        value
      FROM
        lock_timeouts
    `.execute(db);
    expect(rows).toStrictEqual([{ value: "100ms" }]);
  });

  it("fails a migration that waits longer for a lock, and applies nothing", async () => {
    const applied = {
      "29990101000001-one.sql": "CREATE TABLE one (id INT8 PRIMARY KEY);",
    };
    const before = await migrateToLatest(db, {
      folder: await folderWith(applied),
    });
    expect(before.error).toBeUndefined();

    const folder = await folderWith({
      ...applied,
      "29990101000002-add-name.sql": "ALTER TABLE one ADD COLUMN name TEXT;",
    });
    // Another connection holds the table, like a long query would.
    const result = await db.transaction().execute(async (trx) => {
      await sql`
        LOCK TABLE one IN ACCESS SHARE MODE
      `.execute(trx);
      return migrateToLatest(db, { folder, lockTimeout: "100ms" });
    });
    // 55P03: lock_not_available.
    expect(result.error).toMatchObject({ code: "55P03" });
    const { rows } = await sql<{ name: string }>`
      SELECT
        column_name AS name
      FROM
        information_schema.columns
      WHERE
        table_name = 'one'
    `.execute(db);
    expect(rows).toStrictEqual([{ name: "id" }]);
  });
});

describe("int8", () => {
  it("is read and written as bigint, beyond what a number holds", async () => {
    const amount = 9_007_199_254_740_993n;
    const { rows } = await sql<{ amount: bigint }>`
      SELECT
        ${amount}::INT8 AS amount
    `.execute(db);
    expect(rows).toStrictEqual([{ amount }]);
  });
});
