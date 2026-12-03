import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  checkMigrationChanges,
  MIGRATIONS_FOLDER,
  migrationFileName,
  migrationTimestamp,
  sqlMigrations,
} from "#/lib/db/migrations";

describe("checkMigrationChanges", () => {
  const onBase = [
    "20261201215510-init.sql",
    "20261202090000-create-charges.sql",
  ];

  it("accepts new migrations after the latest one on the base", () => {
    expect(
      checkMigrationChanges(onBase, [
        { status: "A", file: "20261203100000-add-paid-at.sql" },
        { status: "A", file: "20261203110000-index-paid-at.sql" },
      ]),
    ).toStrictEqual([]);
  });

  it("accepts anything when the base has no migrations", () => {
    expect(
      checkMigrationChanges(
        [],
        [{ status: "A", file: "20261201215510-init.sql" }],
      ),
    ).toStrictEqual([]);
  });

  it("ignores files that aren't migrations", () => {
    expect(
      checkMigrationChanges(onBase, [{ status: "M", file: "README.md" }]),
    ).toStrictEqual([]);
  });

  it.each(["M", "D", "T"])(
    "refuses a migration of the base that was changed (%s)",
    (status) => {
      expect(
        checkMigrationChanges(onBase, [
          { status, file: "20261201215510-init.sql" },
        ]),
      ).toStrictEqual([
        `20261201215510-init.sql: changed (${status}) a migration that may be applied. Add a new one instead.`,
      ]);
    },
  );

  it.each([
    ["older than the latest", "20261202080000-add-paid-at.sql"],
    ["as old as the latest", "20261202090000-add-paid-at.sql"],
    // Written in the same second on another machine.
    ["as old as the latest, after it by name", "20261202090000-drop-x.sql"],
  ])("refuses a new migration %s", (_reason, file) => {
    expect(
      checkMigrationChanges(onBase, [{ status: "A", file }]),
    ).toStrictEqual([
      `${file}: isn't newer than 20261202090000-create-charges.sql, the latest on the base. Give it a new timestamp: aube run db:new --filter api <what-it-does>, then move its SQL there.`,
    ]);
  });
});

describe("migrationFileName", () => {
  const now = Temporal.Instant.from("2026-12-02T14:30:05.987Z");

  it.each([
    ["create-charges", "20261202143005-create-charges.sql"],
    ["Create charges", "20261202143005-create-charges.sql"],
    ["  add paid_at to charges! ", "20261202143005-add-paid-at-to-charges.sql"],
    ["añadir índice", "20261202143005-anadir-indice.sql"],
  ])("names %j after the UTC time: %s", (name, file) => {
    expect(migrationFileName(name, now)).toBe(file);
    expect(migrationTimestamp(file)).toStrictEqual(
      Temporal.Instant.from("2026-12-02T14:30:05Z"),
    );
  });

  it.each(["", "  ", "---", "¿?"])(
    "refuses %j: nothing to name it with",
    (name) => {
      expect(migrationFileName(name, now)).toBeUndefined();
    },
  );
});

describe("migrationTimestamp", () => {
  it("reads the UTC time a migration was written from its name", () => {
    expect(
      migrationTimestamp("20261201215510-create-charges.sql"),
    ).toStrictEqual(Temporal.Instant.from("2026-12-01T21:55:10Z"));
  });

  it.each([
    ["a sequence number", "0001-init.sql"],
    ["13 digits", "2026120121551-init.sql"],
    ["15 digits", "202612012155100-init.sql"],
    ["an underscore", "20261201215510_init.sql"],
    ["capitals", "20261201215510-Init.sql"],
    ["no name", "20261201215510.sql"],
    ["no timestamp", "init.sql"],
    ["month 13", "20261301000000-init.sql"],
    ["February 30th", "20260230000000-init.sql"],
    ["hour 24", "20261201240000-init.sql"],
    ["second 60", "20261201215560-init.sql"],
  ])("refuses %s: %s", (_reason, file) => {
    expect(migrationTimestamp(file)).toBeUndefined();
  });
});

describe("sqlMigrations", () => {
  const folders: string[] = [];

  async function folderWith(files: string[]) {
    const folder = await mkdtemp(path.join(tmpdir(), "migrations-"));
    folders.push(folder);
    await Promise.all(
      files.map((file) => writeFile(path.join(folder, file), "SELECT 1;")),
    );
    return folder;
  }

  afterEach(async () => {
    await Promise.all(
      folders.splice(0).map((folder) => rm(folder, { recursive: true })),
    );
  });

  it("names each migration after its .sql file and skips other files", async () => {
    const folder = await folderWith([
      "20261202090000-add-paid-at.sql",
      "20261201215510-create-charges.sql",
      "README.md",
    ]);
    const migrations = await sqlMigrations({ folder }).getMigrations();
    expect(Object.keys(migrations).toSorted()).toStrictEqual([
      "20261201215510-create-charges",
      "20261202090000-add-paid-at",
    ]);
  });

  it("has no down: migrations only go forward", async () => {
    const folder = await folderWith(["20261201215510-create-charges.sql"]);
    const migrations = await sqlMigrations({ folder }).getMigrations();
    expect(migrations["20261201215510-create-charges"]).not.toHaveProperty(
      "down",
    );
  });

  it.each(["0001-charges.sql", "20261201215510_charges.sql", "charges.sql"])(
    "refuses %s: its name wouldn't sort by when it was written",
    async (file) => {
      const folder = await folderWith([
        "20261201215510-create-charges.sql",
        file,
      ]);
      await expect(sqlMigrations({ folder }).getMigrations()).rejects.toThrow(
        `Invalid migration name "${file}"`,
      );
    },
  );

  it("refuses two migrations with the same timestamp", async () => {
    const folder = await folderWith([
      "20261201215510-create-charges.sql",
      "20261201215510-create-refunds.sql",
    ]);
    await expect(sqlMigrations({ folder }).getMigrations()).rejects.toThrow(
      'Migrations "20261201215510-create-charges.sql" and "20261201215510-create-refunds.sql" share a timestamp',
    );
  });

  it("reads the committed migrations, none of them written in the future", async () => {
    const migrations = await sqlMigrations().getMigrations();
    const files = (await readdir(MIGRATIONS_FOLDER)).filter((file) =>
      file.endsWith(".sql"),
    );
    expect(Object.keys(migrations)).toHaveLength(files.length);
    const now = Temporal.Now.instant().epochMilliseconds;
    for (const file of files) {
      expect(migrationTimestamp(file)?.epochMilliseconds).toBeLessThanOrEqual(
        now,
      );
    }
  });
});
