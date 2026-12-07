import { lamports } from "@solana/kit";

/**
 * Below this the fee payer is low and the API warns: 0.1 SOL, about 10,000
 * payments at 10,000 lamports each (5,000 per signature: the fee payer's and
 * the student's).
 */
export const FEE_PAYER_LOW_BALANCE = lamports(100_000_000n);

export const FEE_PAYER_BALANCE_CHECK_INTERVAL_MS = 10 * 60_000;
