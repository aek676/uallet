// Loads and validates the env (`.env.schema`) before anything reads `ENV`.
// oxlint-disable-next-line import/no-unassigned-import
import "varlock/auto-load";
import { cron } from "@elysiajs/cron";

import {
  app,
  closeDependencies,
  emailCodes,
  feePayer,
  studentSessions,
} from "#/app";
import { EXPIRED_CLEANUP_PATTERN } from "#/config/cleanup";
import { ENV } from "#/config/env";
import {
  FEE_PAYER_BALANCE_CHECK_PATTERN,
  FEE_PAYER_LOW_BALANCE,
} from "#/config/fee-payer";
import { deleteExpired } from "#/lib/expired-cleanup";
import { checkFeePayerBalance } from "#/lib/fee-payer-balance";
import { log } from "#/lib/logger";
import { createBalanceSource } from "#/lib/solana-rpc";

const getBalance = createBalanceSource(ENV.solanaRpcUrl);

const server = app
  .use(
    cron({
      name: "check-fee-payer-balance",
      pattern: FEE_PAYER_BALANCE_CHECK_PATTERN,
      protect: true,
      run: () =>
        checkFeePayerBalance({
          getBalance,
          feePayer: feePayer.address,
          threshold: FEE_PAYER_LOW_BALANCE,
          log,
        }),
    }),
  )
  .use(
    cron({
      name: "delete-expired",
      pattern: EXPIRED_CLEANUP_PATTERN,
      protect: true,
      run: () =>
        deleteExpired({
          deletions: {
            "email codes": emailCodes.deleteExpiredCodes,
            challenges: studentSessions.deleteExpiredChallenges,
            sessions: studentSessions.deleteExpiredSessions,
          },
          log,
        }),
    }),
  )
  .listen(ENV.port);

// Also run every job now, without waiting for its first time.
for (const job of Object.values(server.store.cron)) void job.trigger();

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
