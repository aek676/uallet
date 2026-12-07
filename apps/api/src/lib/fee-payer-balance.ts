import type { Address, Lamports } from "@solana/kit";

import type { log as Logger } from "#/lib/logger";
import type { GetBalance } from "#/lib/solana-rpc";

type BalanceLog = Pick<typeof Logger, "info" | "warn" | "error">;

type CheckOptions = {
  getBalance: GetBalance;
  feePayer: Address;
  threshold: Lamports;
  log: BalanceLog;
};

/** Logs the fee payer's balance (in lamports, as strings): a warning when it is below `threshold`. Never throws. */
export async function checkFeePayerBalance({
  getBalance,
  feePayer,
  threshold,
  log,
}: CheckOptions): Promise<void> {
  try {
    const balance = await getBalance(feePayer);
    const fields = {
      feePayer,
      balance: balance.toString(),
      threshold: threshold.toString(),
    };
    if (balance < threshold) {
      log.warn(fields, "The fee payer is running low: top it up");
    } else {
      log.info(fields, "The fee payer's balance is fine");
    }
  } catch (error) {
    log.error(
      { feePayer, err: error },
      "Couldn't read the fee payer's balance",
    );
  }
}

/**
 * Checks now and every `intervalMs`, skipping a tick while a check is still
 * running. Returns a function that stops it.
 */
export function startFeePayerBalanceMonitor({
  intervalMs,
  ...options
}: CheckOptions & { intervalMs: number }): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await checkFeePayerBalance(options);
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
