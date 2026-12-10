import { useSyncExternalStore } from "react";

import {
  paymentHistory,
  type SentPayment,
  sentPayments,
} from "#/features/pay/stores/sent-payments";

/** This device's payments, newest first, as `paymentHistory` lists them. */
export function usePaymentHistory(): SentPayment[] {
  const payments = useSyncExternalStore(
    sentPayments.subscribe,
    sentPayments.getSnapshot,
  );
  return paymentHistory(payments);
}
