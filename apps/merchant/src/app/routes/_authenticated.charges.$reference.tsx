import { isAddress } from "@solana/kit";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";

import { isApiError } from "@repo/api-client/errors";

import { DeadEndCard } from "#/components/dead-end-card";
import { LoadErrorScreen } from "#/components/load-error-screen";
import { LoadingScreen } from "#/components/loading-screen";
import {
  notCancellableStatusOf,
  useCancelCharge,
} from "#/features/charge/api/cancel-charge";
import { ChargePayment } from "#/features/charge/components/charge-payment";
import { useChargeRecord } from "#/features/charge/hooks/use-charge-record";
import { toScreenCharge } from "#/features/charge/utils/charge";
import { useMerchant } from "#/hooks/use-merchant-access";
import { m } from "#/paraglide/messages.js";

export const Route = createFileRoute("/_authenticated/charges/$reference")({
  params: {
    // An invalid reference doesn't match the route: "not found".
    parse: ({ reference }) => (isAddress(reference) ? { reference } : false),
    stringify: ({ reference }) => ({ reference }),
  },
  component: ChargeScreen,
});

function ChargeScreen() {
  const merchant = useMerchant();
  const { reference } = Route.useParams();
  const navigate = Route.useNavigate();
  const state = useChargeRecord(reference);
  const { mutateAsync: cancel } = useCancelCharge(reference);

  function goHome() {
    // Replace: back or forward never bring a closed charge back.
    void navigate({ to: "/", replace: true });
  }

  async function cancelCharge() {
    try {
      await cancel();
      goHome();
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        goHome();
        return;
      }
      const status = notCancellableStatusOf(error);
      // A paid charge stays: the watcher is about to show "Paid".
      if (status === "paid") return;
      if (status) {
        goHome();
        return;
      }
      toast.error(m.merchant_charge_cancel_failed());
    }
  }

  if (state.status === "loading") return <LoadingScreen />;
  if (state.status === "not-found") {
    return (
      <DeadEndCard
        title={m.merchant_charge_not_found_title()}
        description={m.merchant_charge_not_found_description()}
      />
    );
  }
  if (state.status === "failed") {
    return <LoadErrorScreen title={m.merchant_charge_load_error_title()} />;
  }

  const charge = toScreenCharge(state.record, merchant);
  switch (state.record.status) {
    case "pending":
    case "paid":
      // Paid charges mount the watcher too: it finds the payment again, and
      // `knownPaid` keeps it off the QR — showing a checking card — until it
      // does.
      return (
        <ChargePayment
          key={charge.link}
          charge={charge}
          knownPaid={state.record.status === "paid"}
          onClose={goHome}
          onCancel={cancelCharge}
        />
      );
    case "cancelled":
      return (
        <DeadEndCard
          title={m.merchant_charge_cancelled_title()}
          description={m.merchant_charge_cancelled_description()}
        />
      );
    case "expired":
      return (
        <DeadEndCard
          title={m.merchant_charge_expired_title()}
          description={m.merchant_charge_expired_description()}
        />
      );
    default:
      return null;
  }
}
