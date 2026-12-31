import type { Address, Signature } from "@solana/kit";
import type { ColumnType } from "kysely";

export interface Database {
  accounts: AccountsTable;
  challenges: ChallengesTable;
  charges: ChargesTable;
  email_codes: EmailCodesTable;
  passkeys: PasskeysTable;
  sessions: SessionsTable;
  wallet_creations: WalletCreationsTable;
}

/**
 * `20261227234544-create-accounts-and-email-codes.sql`. Nothing in it says
 * whose an account is or which wallet is theirs without the keys outside the
 * database.
 */
export interface AccountsTable {
  /** Random (`crypto.randomUUID()`), never a sequence. */
  number: ColumnType<string, string, never>;
  /** With `number`, works out the wallet's address: starts at 1. */
  wallet_number: number;
  /** HMAC-SHA256 of the normalized email, 32 bytes: unique. */
  email_hmac: ColumnType<Uint8Array, Uint8Array, never>;
  /** The email, AES-256-GCM. */
  email_encrypted: Uint8Array;
  /**
   * The day it was created, as `YYYY-MM-DD` (`date` is read as text): never
   * the time.
   */
  created_on: ColumnType<string, string, never>;
}

/** One pending code per email, replaced by the next one asked for. */
export interface EmailCodesTable {
  email_hmac: ColumnType<Uint8Array, Uint8Array, never>;
  /** Keyed HMAC of the code, 32 bytes. */
  code_hash: Uint8Array;
  /** Checks spent on this code, the right one included. */
  attempts: number;
  expires_at: Date;
}

/**
 * `20261227235320-create-passkeys-and-wallet-creations.sql`. Only the
 * credential id: never the public key, which is on-chain and leads to the
 * wallet. An account may have several for a moment, while its wallet is being
 * created.
 */
export interface PasskeysTable {
  /** WebAuthn credential id, 1 to 1023 bytes. */
  credential_id: Uint8Array;
  account_number: ColumnType<string, string, never>;
}

/** How many wallets were created each day, for the daily cap: no accounts. */
export interface WalletCreationsTable {
  /** `YYYY-MM-DD` (`date` is read as text). */
  day: ColumnType<string, string, never>;
  count: number;
}

/**
 * `20261228213947-create-sessions-and-challenges.sql`. A student's session,
 * which ends with its passkey.
 */
export interface SessionsTable {
  /** SHA-256 of the token, 32 bytes. */
  token_hash: ColumnType<Uint8Array, Uint8Array, never>;
  credential_id: ColumnType<Uint8Array, Uint8Array, never>;
  /** The last UTC day it works, `YYYY-MM-DD` (`date` is read as text). */
  expires_on: string;
}

/** The nonces passkeys sign, each usable once. Same migration. */
export interface ChallengesTable {
  /** SHA-256 of the nonce, 32 bytes. */
  nonce_hash: ColumnType<Uint8Array, Uint8Array, never>;
  expires_at: ColumnType<Date, Date, never>;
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
