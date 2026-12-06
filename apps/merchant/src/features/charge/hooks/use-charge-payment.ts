import type { Signature } from "@solana/kit";
import { useAction, useClient } from "@solana/react";
import { useEffect, useState } from "react";

import { PAYMENT_TOKEN } from "@repo/payments/config";

import { reportPaymentUntilAgreed } from "#/features/charge/api/report-payment-until-agreed";
import type { Charge } from "#/features/charge/utils/charge";
import { createRpcPaymentSource } from "#/features/charge/utils/rpc-payment-source";
import {
  type DetectedPayment,
  waitForPayment,
} from "#/features/charge/utils/wait-for-payment";
import { useMerchantApi } from "#/hooks/use-merchant-access";
import type { SolanaClient } from "#/lib/solana-client";
import { chargeTimings, toChargeTiming } from "#/stores/charge-timings";

export type ChargePaymentState =
  | { status: "waiting" }
  /** A transaction mentions the charge and is being validated. */
  | { status: "checking" }
  | { status: "paid"; payment: DetectedPayment }
  /** We stopped listening (connection, RPC...): `retry` listens again. */
  | { status: "error" };

/**
 * Watches the chain for the payment of `charge` while mounted. Mount it once
 * per charge (`key`): it doesn't start over when the charge changes.
 *
 * It keeps how each payment was detected in `chargeTimings`, once per
 * payment. A transaction the API refuses because it paid another charge is
 * ignored and the wait goes on; only the API's silence falls back to showing
 * "Paid" from the local validation.
 */
export function useChargePayment(charge: Charge) {
  const client = useClient<SolanaClient>();
  const api = useMerchantApi();
  const [checking, setChecking] = useState(false);
  // Transactions the API says paid another charge: not this one's payment.
  // Kept across `retry`, so a restarted watcher doesn't detect them again.
  const [refused] = useState(() => new Set<Signature>());

  const { dispatch, data, isError, isRunning } = useAction(
    async (abortSignal: AbortSignal) => {
      for (;;) {
        // A watcher that failed mid-check doesn't report the end of it: the
        // next one starts from waiting.
        setChecking(false);
        const payment = await waitForPayment(
          createRpcPaymentSource(client),
          charge.request,
          PAYMENT_TOKEN,
          { abortSignal, onChecking: setChecking, ignoredSignatures: refused },
        );
        // Let the API verify the same transaction and record it. The screen
        // stays on "Checking" meanwhile, even past the charge's expiry. The
        // API's refusal wins, but a slow or silent API doesn't hold "Paid"
        // back.
        setChecking(true);
        const outcome = await reportPaymentUntilAgreed(
          api,
          charge.reference,
          payment.signature,
          { abortSignal },
        );
        // The API credited another transaction: this one isn't the payment
        // it recorded. Keep listening: the watcher finds the credited one.
        if (outcome === "rejected" || outcome === "paid-by-another") {
          refused.add(payment.signature);
          setChecking(false);
          continue;
        }
        // Reloading a paid charge finds its payment again: count it once.
        const known = chargeTimings
          .getSnapshot()
          .some((timing) => timing.signature === payment.signature);
        if (!known) chargeTimings.add(toChargeTiming(payment));
        return payment;
      }
    },
  );

  // Listen while mounted: `useAction` aborts the call when it unmounts.
  useEffect(() => {
    dispatch();
  }, [dispatch]);

  function state(): ChargePaymentState {
    if (data) return { status: "paid", payment: data };
    if (isRunning) return { status: checking ? "checking" : "waiting" };
    // Idle only before the effect runs.
    return { status: isError ? "error" : "waiting" };
  }

  return {
    state: state(),
    /** Listens again. It also finds a payment that landed in the meantime. */
    retry: dispatch,
  };
}
