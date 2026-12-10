import type { Slot } from "@solana/kit";

/**
 * How an attempt whose outcome we didn't know ended, checked again later:
 * - `landed`: it's confirmed and succeeded, the charge is paid.
 * - `failed`: it's confirmed with an error, the money didn't move.
 * - `expired`: it never landed and its blockhash expired, so it never will.
 * - `unknown`: it may still land, or we couldn't tell: paying again could pay
 *   twice.
 */
export type SentPaymentOutcome = "landed" | "failed" | "expired" | "unknown";

/** The fields of `getSignatureStatuses` we read: `null` if never seen. */
export type SignatureStatus = {
  err: unknown;
  confirmationStatus: "processed" | "confirmed" | "finalized" | null;
} | null;

/** A blockhash is valid for this many blocks after its own. */
const MAX_BLOCKHASH_AGE = 150n;
/**
 * How far ahead of the wallet's RPC the API's may be when it read the
 * blockhash: generous, it only delays unlocking.
 */
const RPC_SKEW_MARGIN = 150n;

/**
 * `heightBound` is a block height the wallet read at `confirmed` after the
 * attempt: the attempt's blockhash is no newer (give or take
 * `RPC_SKEW_MARGIN`), so past `heightBound + MAX_BLOCKHASH_AGE +
 * RPC_SKEW_MARGIN` at `finalized` no block to come can include it. Nothing
 * from the API is trusted for this: its `lastValidBlockHeight` isn't covered
 * by the fee payer's signature, and `isBlockhashValid` can't tell a blockhash
 * too new for `finalized` from an expired one.
 *
 * A missing status only proves it never landed if it describes `finalized`'s
 * slot or a later one (RPCs behind a load balancer answer from different
 * nodes): read `finalized` first.
 */
export function resolveSentPayment({
  status,
  finalized,
  heightBound,
}: {
  status: { slot: Slot; value: SignatureStatus };
  finalized: { slot: Slot; blockHeight: bigint };
  heightBound: bigint | null;
}): SentPaymentOutcome {
  if (status.value !== null) {
    const { confirmationStatus, err } = status.value;
    // `processed` can still be dropped with its fork.
    if (
      confirmationStatus !== "confirmed" &&
      confirmationStatus !== "finalized"
    )
      return "unknown";
    return err === null ? "landed" : "failed";
  }
  return heightBound !== null &&
    status.slot >= finalized.slot &&
    finalized.blockHeight > heightBound + MAX_BLOCKHASH_AGE + RPC_SKEW_MARGIN
    ? "expired"
    : "unknown";
}
