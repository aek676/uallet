import { lamports } from "@solana/kit";

export const FEE_PAYER_LOW_BALANCE = lamports(100_000_000n);

/** When its balance is checked: every 10 minutes. */
export const FEE_PAYER_BALANCE_CHECK_PATTERN = "*/10 * * * *";
