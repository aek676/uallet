import { useSyncExternalStore } from "react";

import type { TransferRequest } from "@repo/payments/solana-pay";

import {
  findSentPayment,
  type SentPayment,
  sentPayments,
} from "#/stores/sent-payments";

export function useSentPayment(
  request: Pick<TransferRequest, "reference">,
): SentPayment | null {
  const payments = useSyncExternalStore(
    sentPayments.subscribe,
    sentPayments.getSnapshot,
  );
  return findSentPayment(payments, request);
}
