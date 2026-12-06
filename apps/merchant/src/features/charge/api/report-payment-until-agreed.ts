import { type Address, getAbortablePromise, type Signature } from "@solana/kit";

import type { ApiClient } from "@repo/api-client/client";

import { reportStoredChargePayment } from "#/features/charge/api/report-charge-payment";

const RETRY_DELAYS_MS = [250, 500, 1000, 2000] as const;

// Above the API's own 5 s RPC timeout (`apps/api/src/lib/solana-rpc.ts`), so a
// slow but working API still answers before the attempt is given up.
const ATTEMPT_TIMEOUT_MS = 10_000;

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
  /** How long one report may take before it is given up as failed. */
  attemptTimeoutMs?: number;
};

/**
 * How the API took a report: `agreed` (it recorded the payment), `rejected`
 * (the transaction already paid another charge, so it isn't this charge's
 * payment), `paid-by-another` (the charge is paid by a different signature:
 * the API's receipt wins) or `unanswered` (no verdict in time).
 */
export type ReportOutcome =
  | "agreed"
  | "rejected"
  | "paid-by-another"
  | "unanswered";

/**
 * Reports `signature` to the API until its record says the charge is paid by
 * that signature, retrying a few times: the API may not have the transaction
 * at `finalized` yet, or its write may race this read. A failed request spends
 * a try too, and so does one that outlasts its own deadline
 * (`attemptTimeoutMs`): the next retry follows. Resolves `agreed` once the API
 * agrees, `rejected` at once, without retrying, when it refuses because the
 * transaction paid another charge, and `unanswered` when it says nothing in
 * time or `abortSignal` fires, which ends the wait at once, even in the middle
 * of a request. Never rejects: the API's refusal wins, but its silence
 * doesn't, since the merchant's own validation at `finalized` is enough to
 * show "Paid".
 */
export async function reportPaymentUntilAgreed(
  api: ApiClient,
  reference: Address,
  signature: Signature,
  {
    abortSignal,
    retryDelaysMs = RETRY_DELAYS_MS,
    attemptTimeoutMs = ATTEMPT_TIMEOUT_MS,
  }: ReportPaymentOptions,
): Promise<ReportOutcome> {
  try {
    for (const wait of [0, ...retryDelaysMs]) {
      if (wait > 0) await delay(wait, abortSignal);
      abortSignal.throwIfAborted();

      // `setTimeout` rather than `AbortSignal.timeout`: it follows fake timers.
      const deadline = new AbortController();
      const timer = setTimeout(() => {
        deadline.abort();
      }, attemptTimeoutMs);
      try {
        // The combined signal governs the whole report, session included.
        const attempt = AbortSignal.any([abortSignal, deadline.signal]);
        const result = await getAbortablePromise(
          reportStoredChargePayment(api, reference, signature, attempt),
          attempt,
        ).catch(() => {
          // A screen abort ends the wait; a deadline is a failed try.
          abortSignal.throwIfAborted();
          return null;
        });
        if (result && !result.ok && result.error === "pays-another-charge") {
          return "rejected";
        }
        if (result?.ok && result.record.status === "paid") {
          // Paid is final: another signature won, so this isn't its receipt.
          return result.record.paidSignature === signature
            ? "agreed"
            : "paid-by-another";
        }
      } finally {
        clearTimeout(timer);
      }
    }
    return "unanswered";
  } catch {
    return "unanswered";
  }
}
