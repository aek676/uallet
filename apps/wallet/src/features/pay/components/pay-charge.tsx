import { useBlocker } from "@tanstack/react-router";
import { useMemo } from "react";
import { toast } from "sonner";

import type { TransferRequest } from "@repo/payments/solana-pay";

import { useEarlierPayment } from "#/features/pay/api/get-earlier-payment";
import { useSentPaymentOutcome } from "#/features/pay/api/get-sent-payment-outcome";
import { AlreadyPaidScreen } from "#/features/pay/components/already-paid-screen";
import { CannotPayScreen } from "#/features/pay/components/cannot-pay-screen";
import { ChargeLoadScreen } from "#/features/pay/components/charge-load-screen";
import { PaymentConfirmation } from "#/features/pay/components/payment-confirmation";
import { PaymentFailureScreen } from "#/features/pay/components/payment-failure-screen";
import { PaymentSuccess } from "#/features/pay/components/payment-success";
import { usePayableCharge } from "#/features/pay/hooks/use-payable-charge";
import { usePayment } from "#/features/pay/hooks/use-payment";
import { useSentPayment } from "#/features/pay/hooks/use-sent-payment";
import {
  chargeProblemMessage,
  type PaymentLink,
} from "#/features/pay/utils/payable-charge";
import type { PaymentFailure } from "#/features/pay/utils/payment-failure";
import { m } from "#/paraglide/messages.js";

type PayChargeProps = {
  link: PaymentLink;
  /** The payment token balance, while it's known. */
  balance: bigint | undefined;
  onClose: () => void;
};

/**
 * Paying a charge, from loading it to the result. Mount it with a new `key`
 * per link: the payment lives as long as this component.
 */
export function PayCharge({ link, balance, onClose }: PayChargeProps) {
  const { pay, paying, signature, timing, failure } = usePayment();
  const state = usePayableCharge(link);
  // Stable for the lifetime of the link: both checks read only the reference,
  // and the short link has it before the charge loads.
  const paymentReference = useMemo<Pick<TransferRequest, "reference">>(
    () => ({ reference: [link.reference] }),
    [link],
  );
  const sent = useSentPayment(paymentReference);
  const sentOutcome = useSentPaymentOutcome(sent);
  const earlierPayment = useEarlierPayment(paymentReference);

  // A sent payment can't be cancelled: leaving or reloading now would hide
  // how it ended, which decides whether paying again is safe.
  useBlocker({
    shouldBlockFn: () => {
      toast.info(m.wallet_payment_in_progress());
      return true;
    },
    enableBeforeUnload: true,
    disabled: !paying,
  });

  if (state.status === "loading") {
    return (
      <ChargeLoadScreen failure={null} onRetry={onClose} onCancel={onClose} />
    );
  }
  if (state.status === "failed") {
    return (
      <ChargeLoadScreen
        failure={state.problem}
        onRetry={state.retry}
        onCancel={onClose}
      />
    );
  }
  if (state.status === "rejected") {
    return (
      <CannotPayScreen
        description={chargeProblemMessage(state.problem)}
        onClose={onClose}
      />
    );
  }

  const { charge } = state;
  if (signature) {
    return (
      <PaymentSuccess
        charge={charge}
        signature={signature}
        timing={timing}
        onDone={onClose}
      />
    );
  }

  // After a reload, this device's record is all that's left of a payment it
  // sent: it hides "Pay" without waiting for `useEarlierPayment`, until
  // checking it again shows it failed or expired without landing.
  const sentFailure: PaymentFailure | null =
    sent && sentOutcome === "unknown"
      ? { kind: "unknown", signature: sent.signature }
      : null;
  const sentLanded =
    sent && (sent.confirmed || sentOutcome === "landed")
      ? sent.signature
      : null;
  const shownFailure = failure ?? sentFailure;
  // It may have gone through, or it already did: paying again would charge
  // twice. While paying, a payment that shows up is ours.
  const paidWith = sentLanded ?? earlierPayment;
  const alreadyPaid = paidWith !== null && !paying;

  if (shownFailure && !paying) {
    return (
      <PaymentFailureScreen
        charge={charge}
        failure={shownFailure}
        onRetry={alreadyPaid ? null : () => pay(charge)}
        onClose={onClose}
      />
    );
  }
  if (alreadyPaid) {
    return (
      <AlreadyPaidScreen
        charge={charge}
        signature={paidWith}
        onClose={onClose}
      />
    );
  }

  return (
    <PaymentConfirmation
      charge={charge}
      balance={balance}
      paying={paying}
      onPay={() => pay(charge)}
      onCancel={onClose}
    />
  );
}
