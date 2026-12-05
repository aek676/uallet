import { RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@repo/ui/components/button";

import { DeadEndCard } from "#/components/dead-end-card";
import { ChargeChecking } from "#/features/charge/components/charge-checking";
import { ChargePaid } from "#/features/charge/components/charge-paid";
import { ChargeQr } from "#/features/charge/components/charge-qr";
import { useChargePayment } from "#/features/charge/hooks/use-charge-payment";
import type { Charge } from "#/features/charge/utils/charges-api";
import { m } from "#/paraglide/messages.js";

type ChargePaymentProps = {
  charge: Charge;
  /** The API already recorded the payment, even if this screen expired. */
  knownPaid: boolean;
  onClose: () => void;
  onCancel: () => Promise<void>;
};

/**
 * A charge from the QR code until it's paid. Mount it with the charge's `link`
 * as `key`: the payment watcher lives as long as this component.
 */
export function ChargePayment({
  charge,
  knownPaid,
  onClose,
  onCancel,
}: ChargePaymentProps) {
  const { state, retry } = useChargePayment(charge);
  const [now, setNow] = useState(() => Date.now());

  // Re-render at the charge's expiry. The watcher stays mounted: a payment
  // that lands afterwards still wins, as it's final on-chain. A 0 ms timeout
  // covers a render that happened just before expiry (state can't be set
  // straight in the effect).
  useEffect(() => {
    const remaining = charge.expiresAt.getTime() - Date.now();
    const timeout = setTimeout(
      () => setNow(Date.now()),
      Math.max(remaining, 0),
    );
    return () => clearTimeout(timeout);
  }, [charge.expiresAt]);

  // Paid first, whether the API said so or the watcher just found it.
  if (state.status === "paid") {
    return (
      <ChargePaid charge={charge} payment={state.payment} onDone={onClose} />
    );
  }

  if (charge.expiresAt.getTime() <= now) {
    // The API already recorded the payment: say it's being found again, never
    // "Expired". The paid branch takes over when the watcher finds it.
    if (knownPaid) {
      return (
        <ChargeChecking error={state.status === "error"} onRetry={retry} />
      );
    }

    // Expired and unpaid. A payment that landed after expiry still wins, so a
    // stopped watcher stays restartable; a running one keeps listening.
    return (
      <DeadEndCard
        title={m.merchant_charge_expired_title()}
        description={m.merchant_charge_expired_description()}
        action={
          state.status === "error" ? (
            <Button
              variant="outline"
              size="lg"
              className="flex-1"
              onClick={retry}
            >
              <RefreshCwIcon />
              {m.retry()}
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <ChargeQr
      charge={charge}
      status={state.status}
      onRetry={retry}
      onCancel={onCancel}
    />
  );
}
