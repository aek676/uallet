import { createFileRoute } from "@tanstack/react-router";

import { DeadEndScreen } from "#/components/dead-end-screen";
import { QrScanner } from "#/features/pay/components/qr-scanner";
import { toPaymentLink } from "#/features/pay/utils/payment-link";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import { m } from "#/paraglide/messages.js";

export const Route = createFileRoute("/_authenticated/scan")({
  component: Scan,
});

function Scan() {
  const { payer } = useConnectedAccount();

  // Not even the camera for an account that can't pay.
  return payer ? (
    <Scanner />
  ) : (
    <DeadEndScreen
      title={m.wallet_pay_unavailable_title()}
      description={m.wallet_pay_unavailable_description()}
    />
  );
}

function Scanner() {
  const navigate = Route.useNavigate();

  // Both replace the scanner in the history: going back must not turn the
  // camera on again.
  return (
    <QrScanner
      onLink={(link) =>
        void navigate({
          to: "/pay",
          search: { link: toPaymentLink(link) },
          replace: true,
        })
      }
      onCancel={() => void navigate({ to: "/", replace: true })}
    />
  );
}
