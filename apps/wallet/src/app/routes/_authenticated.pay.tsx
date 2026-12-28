import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";

import { DeadEndScreen } from "#/components/dead-end-screen";
import { usePaymentTokenBalance } from "#/features/balance/hooks/use-payment-token-balance";
import { CannotPayScreen } from "#/features/pay/components/cannot-pay-screen";
import { PayCharge } from "#/features/pay/components/pay-charge";
import { paySearchSchema } from "#/features/pay/utils/pay-search";
import { checkPaymentLink } from "#/features/pay/utils/payment-link";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import { m } from "#/paraglide/messages.js";

export const Route = createFileRoute("/_authenticated/pay")({
  validateSearch: paySearchSchema,
  component: Pay,
});

function Pay() {
  const { payer } = useConnectedAccount();

  return payer ? (
    <PayLink />
  ) : (
    <DeadEndScreen
      title={m.wallet_pay_unavailable_title()}
      description={m.wallet_pay_unavailable_description()}
    />
  );
}

function PayLink() {
  const { link } = Route.useSearch();
  const { address } = useConnectedAccount();
  const { amount, error, refreshing, refresh } =
    usePaymentTokenBalance(address);
  const balance = {
    amount,
    failed: error !== undefined,
    refreshing,
    refresh,
  };
  const navigate = Route.useNavigate();
  const close = () => void navigate({ to: "/", replace: true });
  // Memoized: `PayCharge` loads once per link object.
  const result = useMemo(() => checkPaymentLink(link), [link]);

  if (!result.success) {
    return <CannotPayScreen description={result.message} onClose={close} />;
  }

  return (
    // Keyed: another link is another payment, from scratch.
    <PayCharge
      key={link}
      link={result.link}
      balance={balance}
      onClose={close}
    />
  );
}
