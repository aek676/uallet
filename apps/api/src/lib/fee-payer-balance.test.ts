import { address, type Lamports, lamports } from "@solana/kit";
import { describe, expect, it, vi } from "vitest";

import { checkFeePayerBalance } from "#/lib/fee-payer-balance";

const feePayer = address("11111111111111111111111111111112");
const threshold = lamports(100n);

type Balance = () => Promise<Lamports>;
const logMock = () => ({
  info: vi.fn<(...args: unknown[]) => void>(),
  warn: vi.fn<(...args: unknown[]) => void>(),
  error: vi.fn<(...args: unknown[]) => void>(),
});

function setup(
  getBalance = vi.fn<Balance>(() => Promise.resolve(lamports(1_000n))),
) {
  const log = logMock();
  return {
    getBalance,
    log,
    options: { getBalance, feePayer, threshold, log },
  };
}

describe("checkFeePayerBalance", () => {
  it("doesn't warn when the balance is at or above the threshold", async () => {
    const { log, options } = setup(
      vi.fn<Balance>(() => Promise.resolve(lamports(100n))),
    );
    await checkFeePayerBalance(options);
    expect(log.warn).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalledOnce();
  });

  it("warns with the address and amounts when below the threshold", async () => {
    const { log, options } = setup(
      vi.fn<Balance>(() => Promise.resolve(lamports(99n))),
    );
    await checkFeePayerBalance(options);
    expect(log.warn).toHaveBeenCalledWith(
      { feePayer, balance: "99", threshold: "100" },
      "The fee payer is running low: top it up",
    );
  });

  it("logs an error and doesn't throw when the RPC fails", async () => {
    const failure = new Error("rpc down");
    const { log, options } = setup(
      vi.fn<Balance>(() => Promise.reject(failure)),
    );
    await expect(checkFeePayerBalance(options)).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalledWith(
      { feePayer, err: failure },
      "Couldn't read the fee payer's balance",
    );
  });
});
