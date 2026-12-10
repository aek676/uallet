import { isAddress } from "@solana/kit";
import { createFileRoute } from "@tanstack/react-router";
import { ReceiptTextIcon, SearchIcon } from "lucide-react";
import { toast } from "sonner";

import { isApiError } from "@repo/api-client/errors";

import { ChargeLayout } from "#/components/charge-layout";
import { DeadEndCard } from "#/components/dead-end-card";
import { LoadErrorCard } from "#/components/load-error-card";
import { LoadingScreen } from "#/components/loading-screen";
import { RouteErrorScreen } from "#/components/route-error-screen";
import {
  notCancellableStatusOf,
  useCancelCharge,
} from "#/features/charge/api/cancel-charge";
import { ChargeClosed } from "#/features/charge/components/charge-closed";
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
  errorComponent: ChargeError,
});

function ChargeScreen() {
  return (
    <ChargeLayout>
      <ChargeContent />
    </ChargeLayout>
  );
}

function ChargeError() {
  return (
    <ChargeLayout>
      <RouteErrorScreen />
    </ChargeLayout>
  );
}

function ChargeContent() {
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
        icon={ReceiptTextIcon}
        badge={SearchIcon}
        title={m.merchant_charge_not_found_title()}
        description={m.merchant_charge_not_found_description()}
      />
    );
  }
  if (state.status === "failed") {
    return <LoadErrorCard title={m.merchant_charge_load_error_title()} />;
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
          {...(state.record.paidSignature !== undefined &&
            state.record.paidAt !== undefined && {
              recorded: {
                signature: state.record.paidSignature,
                paidAt: Date.parse(state.record.paidAt),
              },
            })}
          onClose={goHome}
          onCancel={cancelCharge}
        />
      );
    case "cancelled":
    case "expired":
      return <ChargeClosed reason={state.record.status} charge={charge} />;
    default:
      return null;
  }
}
