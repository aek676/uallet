import { BanIcon, TimerOffIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { Amount } from "@repo/ui/components/amount";

import { DeadEndCard } from "#/components/dead-end-card";
import type { Charge } from "#/features/charge/utils/charge";
import { formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

const CLOSED = {
  cancelled: { icon: BanIcon, title: m.merchant_charge_cancelled_title },
  expired: { icon: TimerOffIcon, title: m.merchant_charge_expired_title },
} as const;

type ChargeClosedProps = {
  reason: keyof typeof CLOSED;
  charge: Charge;
  /** An extra action before "New charge". */
  action?: ReactNode;
};

/** A charge that can't be paid anymore, with what it was for. */
export function ChargeClosed({ reason, charge, action }: ChargeClosedProps) {
  const { amount, message } = charge.request;
  const { icon, title } = CLOSED[reason];

  return (
    <DeadEndCard
      icon={icon}
      title={title()}
      description={m.merchant_charge_closed_description()}
      action={action}
    >
      <div className="flex flex-col items-center gap-1 text-center">
        <Amount size="lg" tone="muted">
          {formatEuros(amount, PAYMENT_TOKEN.decimals)}
        </Amount>
        {message && <p className="font-medium wrap-break-word">{message}</p>}
      </div>
    </DeadEndCard>
  );
}
