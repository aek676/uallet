import { createFileRoute } from "@tanstack/react-router";

import { QrScanner } from "#/features/pay/components/qr-scanner";
import { toPaymentLink } from "#/features/pay/utils/payment-link";

export const Route = createFileRoute("/_authenticated/scan")({
  component: Scan,
});

function Scan() {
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
