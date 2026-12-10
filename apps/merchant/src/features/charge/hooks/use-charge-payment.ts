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
  | { status: "checking" }
  | { status: "paid"; payment: DetectedPayment }
  | { status: "error" };

export function useChargePayment(charge: Charge) {
  const client = useClient<SolanaClient>();
  const api = useMerchantApi();
  const [checking, setChecking] = useState(false);
  const [refused] = useState(() => new Set<Signature>());

  const { dispatch, data, isError, isRunning } = useAction(
    async (abortSignal: AbortSignal) => {
      for (;;) {
        setChecking(false);
        const payment = await waitForPayment(
          createRpcPaymentSource(client),
          charge.request,
          PAYMENT_TOKEN,
          { abortSignal, onChecking: setChecking, ignoredSignatures: refused },
        );

        setChecking(true);
        const outcome = await reportPaymentUntilAgreed(
          api,
          charge.reference,
          payment.signature,
          { abortSignal },
        );

        if (outcome === "rejected" || outcome === "paid-by-another") {
          refused.add(payment.signature);
          setChecking(false);
          continue;
        }
        const known = chargeTimings
          .getSnapshot()
          .findLast((timing) => timing.signature === payment.signature);
        if (!known) {
          chargeTimings.add(toChargeTiming(payment));
          return payment;
        }
        // Found again after a reload: it was received when first detected.
        return {
          ...payment,
          via: known.via,
          noticedAt: known.noticedAt,
          detectedAt: known.noticedAt + known.validateMs,
        };
      }
    },
  );

  useEffect(() => {
    dispatch();
  }, [dispatch]);

  function state(): ChargePaymentState {
    if (data) return { status: "paid", payment: data };
    if (isRunning) return { status: checking ? "checking" : "waiting" };
    return { status: isError ? "error" : "waiting" };
  }

  return {
    state: state(),
    retry: dispatch,
  };
}
