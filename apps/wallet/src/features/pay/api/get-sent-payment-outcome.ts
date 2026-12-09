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
    const blockHeight = await rpc
      .getBlockHeight({ commitment: "confirmed" })
      .send({ abortSignal });
    const {
      value: [status],
    } = await rpc
      .getSignatureStatuses([sent.signature], {
        searchTransactionHistory: true,
      })
      .send({ abortSignal });
    return resolveSentPayment({
      status: status ?? null,
      blockHeight,
      lastValidBlockHeight:
        sent.lastValidBlockHeight === undefined
          ? undefined
          : BigInt(sent.lastValidBlockHeight),
    });
  } catch {
    return "unknown";
  }
}

/**
 * How an attempt this device recorded as unknown ended, as a query; skipped
 * when `sent` is `null` or confirmed. The block height is read before the
 * status (see `resolveSentPayment`). A failed check is `unknown`: it never
 * lets the student pay twice. Asked once per load and not kept (`gcTime: 0`).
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
