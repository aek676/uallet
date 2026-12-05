import { type Address, getAbortablePromise, type Signature } from "@solana/kit";

import type { ApiClient } from "@repo/api-client/client";

import { reportStoredChargePayment } from "#/features/charge/utils/charges-api";

const RETRY_DELAYS_MS = [250, 500, 1000, 2000] as const;

function delay(ms: number, abortSignal: AbortSignal): Promise<void> {
  return getAbortablePromise(
    new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    }),
    abortSignal,
  );
}

export type ReportPaymentOptions = {
  abortSignal: AbortSignal;
  /** Waits before each retry; the first report is immediate. */
  retryDelaysMs?: readonly number[];
};

/**
 * Reports `signature` to the API until its record says the charge is paid by
 * that signature, retrying a few times: the API may not have the transaction
 * at `finalized` yet, or its write may race this read. A failed request spends
 * a try too. Resolves `true` once the API agrees, `false` when it doesn't in
 * time or `abortSignal` fires. Never rejects: the merchant's own validation
 * at `finalized` is enough to show "Paid".
 */
export async function reportPaymentUntilAgreed(
  api: ApiClient,
  reference: Address,
  signature: Signature,
  { abortSignal, retryDelaysMs = RETRY_DELAYS_MS }: ReportPaymentOptions,
): Promise<boolean> {
  try {
    for (const wait of [0, ...retryDelaysMs]) {
      if (wait > 0) await delay(wait, abortSignal);
      abortSignal.throwIfAborted();
      const result = await reportStoredChargePayment(api, reference, signature);
      if (
        result.ok &&
        result.record.status === "paid" &&
        result.record.paidSignature === signature
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}
