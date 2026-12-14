import { RefreshCwIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@repo/ui/components/button";

import { ChargeChecking } from "#/features/charge/components/charge-checking";
import { ChargeClosed } from "#/features/charge/components/charge-closed";
import { ChargePaid } from "#/features/charge/components/charge-paid";
import { ChargeQr } from "#/features/charge/components/charge-qr";
import { useChargePayment } from "#/features/charge/hooks/use-charge-payment";
import type { Charge, RecordedPayment } from "#/features/charge/utils/charge";
import { m } from "#/paraglide/messages.js";

type ChargePaymentProps = {
  charge: Charge;
  /** The API already recorded the payment, even if this screen expired. */
  knownPaid: boolean;
  /** The payment the API recorded, if it had. */
  recorded?: RecordedPayment;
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
  recorded,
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
      <ChargePaid
        charge={charge}
        payment={state.payment}
        recorded={recorded}
        onDone={onClose}
      />
    );
  }

  // The API already recorded the payment: while the watcher finds it again,
  // show that — never the QR (it's dead) or "Expired".
  if (knownPaid) {
    return <ChargeChecking error={state.status === "error"} onRetry={retry} />;
  }

  const expired = charge.expiresAt.getTime() <= now;

  // A payment is being validated or reported to the API and the charge has
  // expired: it may still turn out paid, so "Expired" would flash before
  // "Paid". Show that it's being checked, not the QR (it's dead). Before
  // expiry the QR shows the same status itself. If the payment is refused or
  // rejected the status goes back to waiting and the expired card returns.
  if (expired && state.status === "checking") {
    return <ChargeChecking error={false} onRetry={retry} />;
  }

  // Expired and unpaid. A payment that landed after expiry still wins, so a
  // stopped watcher stays restartable; a running one keeps listening.
  if (expired) {
    return (
      <ChargeClosed
        reason="expired"
        charge={charge}
        action={
          state.status === "error" ? (
            <Button variant="outline" size="xl" onClick={retry}>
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
