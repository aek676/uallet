/**
 * How an attempt whose outcome we didn't know ended, checked again later:
 * - `landed`: it's confirmed and succeeded, the charge is paid.
 * - `failed`: it landed with an error, the money didn't move.
 * - `expired`: it never landed and its blockhash expired, so it never will.
 * - `unknown`: it may still land (or we couldn't tell): paying again could
 *   pay twice.
 */
export type SentPaymentOutcome = "landed" | "failed" | "expired" | "unknown";

/** The fields of `getSignatureStatuses` we read: `null` if never seen. */
export type SignatureStatus = {
  err: unknown;
  confirmationStatus: "processed" | "confirmed" | "finalized" | null;
} | null;

/**
 * `blockHeight` must be read **before** `status`: if the chain was already
 * past `lastValidBlockHeight` then, the transaction can only have landed
 * earlier, and a later status read would see it.
 */
export function resolveSentPayment({
  status,
  blockHeight,
  lastValidBlockHeight,
}: {
  status: SignatureStatus;
  blockHeight: bigint;
  /** Unknown for attempts recorded before it was kept. */
  lastValidBlockHeight: bigint | undefined;
}): SentPaymentOutcome {
  if (status !== null) {
    // `processed` can still be dropped with its fork.
    if (status.confirmationStatus === "processed") return "unknown";
    return status.err === null ? "landed" : "failed";
  }
  return lastValidBlockHeight !== undefined &&
    blockHeight > lastValidBlockHeight
    ? "expired"
    : "unknown";
}
