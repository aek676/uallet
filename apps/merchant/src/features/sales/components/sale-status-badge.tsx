import {
  BanIcon,
  CircleCheckIcon,
  ClockIcon,
  TimerOffIcon,
} from "lucide-react";

import { Badge } from "@repo/ui/components/badge";

import type { ChargeStatus } from "#/api/charge-schemas";
import { m } from "#/paraglide/messages.js";

export const STATUS_LABELS = {
  paid: m.merchant_sales_status_paid,
  pending: m.merchant_sales_status_pending,
  cancelled: m.merchant_sales_status_cancelled,
  expired: m.merchant_sales_status_expired,
} satisfies Record<ChargeStatus, () => string>;

const LOOKS = {
  paid: { variant: "success", icon: CircleCheckIcon },
  pending: { variant: "secondary", icon: ClockIcon },
  cancelled: { variant: "muted", icon: BanIcon },
  expired: { variant: "muted", icon: TimerOffIcon },
} as const;

export function SaleStatusBadge({
  status,
  className,
}: {
  status: ChargeStatus;
  className?: string;
}) {
  const { variant, icon: Icon } = LOOKS[status];

  return (
    <Badge variant={variant} className={className}>
      <Icon data-icon="inline-start" aria-hidden />
      {STATUS_LABELS[status]()}
    </Badge>
  );
}
