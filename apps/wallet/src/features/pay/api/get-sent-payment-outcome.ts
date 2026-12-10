import type { Address } from "@solana/kit";
import { useClient } from "@solana/react";
import { queryOptions, skipToken, useQuery } from "@tanstack/react-query";

import type { SentPayment } from "#/features/pay/stores/sent-payments";
import {
  resolveSentPayment,
  type SentPaymentOutcome,
} from "#/features/pay/utils/sent-payment-outcome";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import type { SolanaClient } from "#/lib/solana-client";

async function checkSentPayment(
  sent: SentPayment,
  rpc: SolanaClient["rpc"],
  abortSignal: AbortSignal,
): Promise<SentPaymentOutcome> {
  try {
    // First, so the status below can be checked to describe a later slot.
    const blockhashValid =
      sent.blockhash === undefined
        ? null
        : await rpc
            .isBlockhashValid(sent.blockhash, { commitment: "finalized" })
            .send({ abortSignal });
    const {
      context,
      value: [status],
    } = await rpc
      .getSignatureStatuses([sent.signature], {
        searchTransactionHistory: true,
      })
      .send({ abortSignal });
    return resolveSentPayment({
      status: { slot: context.slot, value: status ?? null },
      blockhashValid:
        blockhashValid === null
          ? null
          : { slot: blockhashValid.context.slot, value: blockhashValid.value },
    });
  } catch {
    return "unknown";
  }
}

/**
 * How an attempt this device recorded as unknown ended, as a query; skipped
 * when `sent` is `null` or confirmed. Whether its signed blockhash is still
 * valid is read before its status (see `resolveSentPayment`). A failed check
 * is `unknown`: it never lets the student pay twice. Asked once per load and not kept (`gcTime: 0`).
 */
export function getSentPaymentOutcomeQueryOptions(
  sent: SentPayment | null,
  { rpc, payer }: { rpc: SolanaClient["rpc"]; payer: Address },
) {
  const pending = sent !== null && !sent.confirmed ? sent : null;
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
 * The outcome of `sent` if it's unconfirmed, checked again; `null` when
 * there's nothing to check, and `unknown` until the check answers.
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
  return data ?? "unknown";
}
