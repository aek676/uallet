import { lamports } from "@solana/kit";

export const FEE_PAYER_LOW_BALANCE = lamports(100_000_000n);

export const FEE_PAYER_BALANCE_CHECK_INTERVAL_MS = 10 * 60_000;
