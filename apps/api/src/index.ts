// Loads and validates the env (`.env.schema`) before anything reads `ENV`.
// oxlint-disable-next-line import/no-unassigned-import
import "varlock/auto-load";
import { accounts, app, closeDependencies, feePayer } from "#/app";
import { EMAIL_CODE_CLEANUP_PATTERN } from "#/config/email-codes";
import { ENV } from "#/config/env";
import {
  FEE_PAYER_BALANCE_CHECK_INTERVAL_MS,
  FEE_PAYER_LOW_BALANCE,
} from "#/config/fee-payer";
import { deleteExpiredEmailCodes } from "#/lib/email/code-cleanup";
import { startFeePayerBalanceMonitor } from "#/lib/fee-payer-balance";
import { log } from "#/lib/logger";
import { createBalanceSource } from "#/lib/solana-rpc";
import { scheduledJob } from "#/plugins/scheduled-job";

const server = app
  .use(
    scheduledJob({
      name: "delete-expired-email-codes",
      pattern: EMAIL_CODE_CLEANUP_PATTERN,
      run: () =>
        deleteExpiredEmailCodes({
          deleteExpiredCodes: accounts.deleteExpiredCodes,
          log,
        }),
      runAtStart: true,
    }),
  )
  .listen(ENV.port);

const stopFeePayerMonitor = startFeePayerBalanceMonitor({
  getBalance: createBalanceSource(ENV.solanaRpcUrl),
  feePayer: feePayer.address,
  threshold: FEE_PAYER_LOW_BALANCE,
  intervalMs: FEE_PAYER_BALANCE_CHECK_INTERVAL_MS,
  log,
});

log.info(`API running at http://localhost:${ENV.port}`);

async function shutdown(signal: NodeJS.Signals) {
  log.info({ signal }, "Shutting down");
  try {
    stopFeePayerMonitor();
    for (const job of Object.values(server.store.cron)) job.stop();
    await server.stop();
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
