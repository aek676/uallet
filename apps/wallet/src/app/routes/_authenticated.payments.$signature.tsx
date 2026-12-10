import { createFileRoute } from "@tanstack/react-router";

import { DeadEndScreen } from "#/components/dead-end-screen";
import { PaymentDetail } from "#/features/history/components/payment-detail";
import { usePaymentHistory } from "#/features/history/hooks/use-payment-history";
import { m } from "#/paraglide/messages.js";

/** One payment of the history: only what this device recorded when paying. */
export const Route = createFileRoute("/_authenticated/payments/$signature")({
  component: Payment,
});

function Payment() {
  const { signature } = Route.useParams();
  const payment = usePaymentHistory().find(
    (sent) => sent.signature === signature,
  );

  if (!payment) {
    return (
      <DeadEndScreen
        title={m.wallet_payment_not_found_title()}
        description={m.wallet_payment_not_found_description()}
      />
    );
  }

  return <PaymentDetail payment={payment} />;
}
