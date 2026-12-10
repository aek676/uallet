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

/** An RPC answer with the slot it describes. */
type AtSlot<T> = { slot: Slot; value: T };

/**
 * `blockhashValid` is `isBlockhashValid` at `finalized` for the attempt's
 * signed blockhash (never the API's `lastValidBlockHeight`, which its fee
 * payer's signature doesn't cover). Once it's false there, no block to come
 * can include the attempt: it landed at or before that slot or never will.
 * So `status` only proves it never landed if it describes that slot or a
 * later one (RPCs behind a load balancer answer from different nodes).
 * `blockhashValid` is `null` for attempts recorded before the blockhash was
 * kept.
 */
export function resolveSentPayment({
  status,
  blockhashValid,
}: {
  status: AtSlot<SignatureStatus>;
  blockhashValid: AtSlot<boolean> | null;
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
  return blockhashValid !== null &&
    !blockhashValid.value &&
    status.slot >= blockhashValid.slot
    ? "expired"
    : "unknown";
}
