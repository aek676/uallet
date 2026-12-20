import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { GenericContainer, Wait } from "testcontainers";
import type { TestProject } from "vitest/node";
import { parse } from "yaml";
import { z } from "zod";

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
    /** Mailpit's SMTP server, as `SMTP_URL`. */
    smtpUrl: string;
    /** Mailpit's web API, which lists the emails it caught. */
    mailpitUrl: string;
  }
}

const Compose = z.object({
  services: z.object({
    postgres: z.object({ image: z.string() }),
    mailpit: z.object({ image: z.string() }),
  }),
});

/** The images of `compose.yaml`, so tests run on what development runs. */
async function composeImages(root: string) {
  const compose: unknown = parse(
    await readFile(join(root, "compose.yaml"), "utf8"),
  );
  const { services } = Compose.parse(compose);
  return { postgres: services.postgres.image, mailpit: services.mailpit.image };
}

export async function setup(project: TestProject) {
  const images = await composeImages(project.config.root);
  const [postgres, mailpit] = await Promise.all([
    new PostgreSqlContainer(images.postgres).start(),
    new GenericContainer(images.mailpit)
      .withExposedPorts(1025, 8025)
      .withWaitStrategy(Wait.forHttp("/readyz", 8025))
      .start(),
  ]);
  const host = mailpit.getHost();
  project.provide("databaseUrl", postgres.getConnectionUri());
  project.provide("smtpUrl", `smtp://${host}:${mailpit.getMappedPort(1025)}`);
  project.provide(
    "mailpitUrl",
    `http://${host}:${mailpit.getMappedPort(8025)}`,
  );
  return async () => {
    await Promise.all([postgres.stop(), mailpit.stop()]);
  };
}
