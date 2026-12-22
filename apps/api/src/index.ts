// Loads and validates the env (`.env.schema`) before anything reads `ENV`.
// oxlint-disable-next-line import/no-unassigned-import
import "varlock/auto-load";
import { accounts, app, closeDependencies, feePayer } from "#/app";
import { EMAIL_CODE_CLEANUP_PATTERN } from "#/config/email-codes";
import { ENV } from "#/config/env";
import {
  FEE_PAYER_BALANCE_CHECK_PATTERN,
  FEE_PAYER_LOW_BALANCE,
} from "#/config/fee-payer";
import { deleteExpiredEmailCodes } from "#/lib/email/code-cleanup";
import { checkFeePayerBalance } from "#/lib/fee-payer-balance";
import { log } from "#/lib/logger";
import { createBalanceSource } from "#/lib/solana-rpc";
import { scheduledJob } from "#/plugins/scheduled-job";

const getBalance = createBalanceSource(ENV.solanaRpcUrl);

const server = app
  .use(
    scheduledJob({
      name: "check-fee-payer-balance",
      pattern: FEE_PAYER_BALANCE_CHECK_PATTERN,
      run: () =>
        checkFeePayerBalance({
          getBalance,
          feePayer: feePayer.address,
          threshold: FEE_PAYER_LOW_BALANCE,
          log,
        }),
      runAtStart: true,
    }),
  )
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

log.info(`API running at http://localhost:${ENV.port}`);

async function shutdown(signal: NodeJS.Signals) {
  log.info({ signal }, "Shutting down");
  try {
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
