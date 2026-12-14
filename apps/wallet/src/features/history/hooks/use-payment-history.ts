import { useSyncExternalStore } from "react";

import { useConnectedAccount } from "#/hooks/use-connected-account";
import {
  type HistoryPayment,
  paymentHistory,
  sentPayments,
} from "#/stores/sent-payments";

/**
 * The connected account's payments from this device, newest first, as
 * `paymentHistory` lists them.
 */
export function usePaymentHistory(): HistoryPayment[] {
  const { address } = useConnectedAccount();
  const payments = useSyncExternalStore(
    sentPayments.subscribe,
    sentPayments.getSnapshot,
  );
  return paymentHistory(payments, address);
}
