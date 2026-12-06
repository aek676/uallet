import type { Address, Signature } from "@solana/kit";
import type { ColumnType } from "kysely";

export interface Database {
  charges: ChargesTable;
}

/**
 * Stored, never computed: expired is a pending charge past `expires_at`.
 * Cancelling and expiring are the API's own and only happen to a pending
 * charge. `paid` copies the chain, so it's final and wins: a payment that
 * lands on a cancelled or expired charge still makes it paid.
 */
export type ChargeStatus = "pending" | "paid" | "cancelled";

/**
 * `20261202221333-create-charges.sql`. Addresses and the signature are base58
 * text, typed with their brands: only this API writes them, from values of
 * those types. Read back as they are, not checked again.
 */
export interface ChargesTable {
  reference: ColumnType<Address, Address, never>;
  merchant: ColumnType<Address, Address, never>;
  /** Base units of `mint` (`int8`, read as a `bigint`). */
  amount: ColumnType<bigint, bigint, never>;
  mint: ColumnType<Address, Address, never>;
  message: ColumnType<string | null, string | null, never>;
  status: ChargeStatus;
  created_at: ColumnType<Date, Date, never>;
  expires_at: ColumnType<Date, Date, never>;
  /**
   * The paying transaction, checked on-chain at `finalized`. One transaction
   * settles at most one charge per merchant and mint: the unique index
   * `charges_one_charge_per_payment` refuses the same signature for another
   * charge of that merchant and mint.
   */
  paid_signature: Signature | null;
  /**
   * That transaction's `blockTime`: from the chain, so it can be checked again
   * like the signature, not when the API saw it.
   */
  paid_at: Date | null;
}
