// Loads and validates the env (`.env.schema`) before anything reads `ENV`.
// oxlint-disable-next-line import/no-unassigned-import
import "varlock/auto-load";
import { app, closeDependencies } from "#/app";
import { ENV } from "#/config/env";
import { log } from "#/lib/logger";

app.listen(ENV.port);

log.info(`API running at http://localhost:${ENV.port}`);

async function shutdown(signal: NodeJS.Signals) {
  log.info({ signal }, "Shutting down");
  try {
    await app.stop();
    await closeDependencies();
  } catch (error) {
    log.error({ err: error }, "Shutdown failed");
    process.exitCode = 1;
  }
  process.exit();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void shutdown(signal);
  });
}
