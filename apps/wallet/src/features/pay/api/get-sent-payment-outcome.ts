import type { Address } from "@solana/kit";
import { useClient } from "@solana/react";
import { queryOptions, skipToken, useQuery } from "@tanstack/react-query";

import {
  resolveSentPayment,
  type SentPaymentOutcome,
} from "#/features/pay/utils/sent-payment-outcome";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import type { SolanaClient } from "#/lib/solana-client";
import {
  recordHeightBound,
  recordLanded,
  recordNotPaid,
  type SentPayment,
} from "#/stores/sent-payments";

async function checkSentPayment(
  sent: SentPayment,
  rpc: SolanaClient["rpc"],
  abortSignal: AbortSignal,
): Promise<SentPaymentOutcome> {
  try {
    // First, so the status below can be checked to describe a later slot.
    const finalized = await rpc
      .getEpochInfo({ commitment: "finalized" })
      .send({ abortSignal });
    const heightBound =
      sent.heightBound === undefined ? null : BigInt(sent.heightBound);
    if (heightBound === null) {
      // Read now, after the attempt: from the next check on, it can expire.
      const { blockHeight } = await rpc
        .getEpochInfo({ commitment: "confirmed" })
        .send({ abortSignal });
      recordHeightBound(sent, blockHeight);
    }
    const {
      context,
      value: [status],
    } = await rpc
      .getSignatureStatuses([sent.signature], {
        searchTransactionHistory: true,
      })
      .send({ abortSignal });
    const outcome = resolveSentPayment({
      status: { slot: context.slot, value: status ?? null },
      finalized: {
        slot: finalized.absoluteSlot,
        blockHeight: finalized.blockHeight,
      },
      heightBound,
    });
    // Final outcomes are remembered: the history shows them, and the next
    // load needn't ask again.
    if (outcome === "landed") recordLanded(sent);
    else if (outcome !== "unknown") recordNotPaid(sent, outcome);
    return outcome;
  } catch {
    return "unknown";
  }
}

/**
 * How an attempt this device recorded as unknown ended, as a query; skipped
 * when `sent` is `null`, confirmed or already found not paid. `finalized` is
 * read before the status (see `resolveSentPayment`). The first check of an
 * attempt records its height bound, so it can only expire from a later one.
 * A failed check is `unknown`: it never lets the student pay twice. Asked
 * once per load and not kept (`gcTime: 0`).
 */
export function getSentPaymentOutcomeQueryOptions(
  sent: SentPayment | null,
  { rpc, payer }: { rpc: SolanaClient["rpc"]; payer: Address },
) {
  const pending =
    sent !== null && !sent.confirmed && sent.outcome === undefined
      ? sent
      : null;
  return queryOptions({
    queryKey: ["wallet", payer, "sent-payment-outcome", pending?.signature],
    queryFn:
      pending === null
        ? skipToken
        : ({ signal }) => checkSentPayment(pending, rpc, signal),
    gcTime: 0,
  });
}

/**
 * The outcome of `sent` if it's unconfirmed: as recorded, or checked again;
 * `null` when it's confirmed or missing, and `unknown` until the check
 * answers.
 */
export function useSentPaymentOutcome(
  sent: SentPayment | null,
): SentPaymentOutcome | null {
  const { rpc } = useClient<SolanaClient>();
  const { address } = useConnectedAccount();
  const { data } = useQuery(
    getSentPaymentOutcomeQueryOptions(sent, { rpc, payer: address }),
  );
  if (sent === null || sent.confirmed) return null;
  return sent.outcome ?? data ?? "unknown";
}
