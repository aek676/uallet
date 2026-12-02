import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { PostgreSqlContainer } from "@testcontainers/postgresql";
import type { TestProject } from "vitest/node";
import { parse } from "yaml";
import { z } from "zod";

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
  }
}

const Compose = z.object({
  services: z.object({ postgres: z.object({ image: z.string() }) }),
});

async function postgresImage(root: string): Promise<string> {
  const compose: unknown = parse(
    await readFile(join(root, "compose.yaml"), "utf8"),
  );
  return Compose.parse(compose).services.postgres.image;
}

export async function setup(project: TestProject) {
  const image = await postgresImage(project.config.root);
  const container = await new PostgreSqlContainer(image).start();
  project.provide("databaseUrl", container.getConnectionUri());
  return async () => {
    await container.stop();
  };
}
