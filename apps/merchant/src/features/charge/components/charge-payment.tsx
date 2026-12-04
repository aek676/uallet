import { useEffect, useState } from "react";

import { DeadEndCard } from "#/components/dead-end-card";
import { ChargePaid } from "#/features/charge/components/charge-paid";
import { ChargeQr } from "#/features/charge/components/charge-qr";
import { useChargePayment } from "#/features/charge/hooks/use-charge-payment";
import type { Charge } from "#/features/charge/utils/charges-api";
import { m } from "#/paraglide/messages.js";

type ChargePaymentProps = {
  charge: Charge;
  onClose: () => void;
  onCancel: () => Promise<void>;
};

/**
 * A charge from the QR code until it's paid. Mount it with the charge's `link`
 * as `key`: the payment watcher lives as long as this component.
 */
export function ChargePayment({
  charge,
  onClose,
  onCancel,
}: ChargePaymentProps) {
  const { state, retry } = useChargePayment(charge);
  const [now, setNow] = useState(() => Date.now());

  // Re-render at the charge's expiry. The watcher stays mounted: a payment
  // that lands afterwards still wins, as it's final on-chain.
  useEffect(() => {
    const remaining = charge.expiresAt.getTime() - Date.now();
    if (remaining <= 0) return undefined;
    const timeout = setTimeout(() => setNow(Date.now()), remaining);
    return () => clearTimeout(timeout);
  }, [charge.expiresAt]);

  if (state.status === "paid") {
    return (
      <ChargePaid charge={charge} payment={state.payment} onDone={onClose} />
    );
  }

  if (charge.expiresAt.getTime() <= now) {
    return (
      <DeadEndCard
        title={m.merchant_charge_expired_title()}
        description={m.merchant_charge_expired_description()}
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
