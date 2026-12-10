import { CheckIcon, ExternalLinkIcon, QrCodeIcon } from "lucide-react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { getExplorerTransactionUrl } from "@repo/payments/explorer";
import { Button } from "@repo/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
} from "@repo/ui/components/empty";

import type { Charge } from "#/features/charge/utils/charge";
import type { DetectedPayment } from "#/features/charge/utils/wait-for-payment";
import { formatDuration, formatEuros, formatTime } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import { toChargeTiming, VIA_LABELS } from "#/stores/charge-timings";

type ChargePaidProps = {
  charge: Charge;
  payment: DetectedPayment;
  onDone: () => void;
};

export function ChargePaid({ charge, payment, onDone }: ChargePaidProps) {
  const { amount, message } = charge.request;

  return (
    <Empty className="m-auto flex-none gap-8 p-0">
      <EmptyHeader className="max-w-md gap-3">
        <EmptyMedia
          aria-hidden
          className="mb-4 size-20 rounded-full bg-success text-primary-foreground ring-10 ring-success-muted [&_svg]:size-10"
        >
          <CheckIcon strokeWidth={3} />
        </EmptyMedia>
        <h1 className="text-4xl font-bold tracking-tight text-success">
          {m.merchant_charge_paid_title()}
        </h1>
        <p className="text-6xl font-semibold tracking-tight tabular-nums">
          {formatEuros(amount, PAYMENT_TOKEN.decimals)}
        </p>
        {message && <p className="text-lg wrap-break-word">{message}</p>}
        <p className="text-sm text-muted-foreground">
          {m.merchant_charge_paid_received_at({
            time: formatTime(payment.detectedAt),
          })}
        </p>
      </EmptyHeader>
      <EmptyContent className="max-w-sm gap-4">
        <Button size="xl" className="w-full" onClick={onDone}>
          <QrCodeIcon />
          {m.merchant_new_charge()}
        </Button>
        <a
          href={getExplorerTransactionUrl(payment.signature)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {m.view_in_explorer()}
          <ExternalLinkIcon className="size-3.5" aria-hidden />
        </a>
        <p className="text-xs text-muted-foreground">
          {m.merchant_charge_paid_detected({
            via: VIA_LABELS[payment.via](),
            duration: formatDuration(toChargeTiming(payment).validateMs),
          })}
        </p>
      </EmptyContent>
    </Empty>
  );
}
