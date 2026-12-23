import { lamports } from "@solana/kit";

/** A bit more than a full day of wallet creations (`WALLETS_PER_DAY`). */
export const FEE_PAYER_LOW_BALANCE = lamports(500_000_000n);

/** When its balance is checked: every 10 minutes. */
export const FEE_PAYER_BALANCE_CHECK_PATTERN = "*/10 * * * *";
