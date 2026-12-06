import { useBlocker } from "@tanstack/react-router";
import { useMemo } from "react";
import { toast } from "sonner";

import type { TransferRequest } from "@repo/payments/solana-pay";

import { DeadEndCard } from "#/components/dead-end-card";
import { ChargeLoadCard } from "#/features/pay/components/charge-load-card";
import { PaymentConfirmation } from "#/features/pay/components/payment-confirmation";
import { PaymentSuccess } from "#/features/pay/components/payment-success";
import { useCharge } from "#/features/pay/hooks/use-charge";
import { useEarlierPayment } from "#/features/pay/hooks/use-earlier-payment";
import { usePayment } from "#/features/pay/hooks/use-payment";
import { useSentPayment } from "#/features/pay/hooks/use-sent-payment";
import {
  chargeProblemMessage,
  type PaymentLink,
} from "#/features/pay/utils/payable-charge";
import type { PaymentFailure } from "#/features/pay/utils/payment-failure";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import { m } from "#/paraglide/messages.js";

type PayChargeProps = {
  link: PaymentLink;
  onClose: () => void;
};

/**
 * Paying a charge, from loading it to the result. Mount it with a new `key`
 * per link: the payment lives as long as this component.
 */
export function PayCharge({ link, onClose }: PayChargeProps) {
  const { address } = useConnectedAccount();
  const { pay, paying, signature, timing, failure } = usePayment();
  const state = useCharge(link, address);
  // Stable for the lifetime of the link: both checks read only the reference,
  // and the short link has it before the charge loads.
  const paymentReference = useMemo<Pick<TransferRequest, "reference">>(
    () => ({
      reference:
        link.kind === "charge-link" ? [link.reference] : link.request.reference,
    }),
    [link],
  );
  const sent = useSentPayment(paymentReference);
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
      <ChargeLoadCard failure={null} onRetry={onClose} onCancel={onClose} />
    );
  }
  if (state.status === "failed") {
    return (
      <ChargeLoadCard
        failure={state.problem}
        onRetry={state.retry}
        onCancel={onClose}
      />
    );
  }
  if (state.status === "rejected") {
    return (
      <DeadEndCard
        title={m.wallet_cannot_pay_title()}
        description={chargeProblemMessage(state.problem)}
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
  // sent: it hides "Pay" without waiting for `useEarlierPayment`.
  const sentFailure: PaymentFailure | null =
    sent && !sent.confirmed
      ? { kind: "unknown", signature: sent.signature }
      : null;

  return (
    <PaymentConfirmation
      charge={charge}
      paying={paying}
      failure={failure ?? sentFailure}
      earlierPayment={sent?.confirmed ? sent.signature : earlierPayment}
      onPay={() => pay(charge)}
      onCancel={onClose}
    />
  );
}
