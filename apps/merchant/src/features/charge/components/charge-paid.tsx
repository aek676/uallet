import { Link } from "@tanstack/react-router";
import {
  CheckIcon,
  ExternalLinkIcon,
  QrCodeIcon,
  ReceiptTextIcon,
} from "lucide-react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { getExplorerTransactionUrl } from "@repo/payments/explorer";
import { Amount } from "@repo/ui/components/amount";
import { Button, buttonVariants } from "@repo/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
} from "@repo/ui/components/empty";
import { IconCircle } from "@repo/ui/components/icon-circle";

import type { Charge, RecordedPayment } from "#/features/charge/utils/charge";
import type { DetectedPayment } from "#/features/charge/utils/wait-for-payment";
import {
  formatDateTime,
  formatDuration,
  formatEuros,
  formatTime,
} from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import { toChargeTiming, VIA_LABELS } from "#/stores/charge-timings";

type ChargePaidProps = {
  charge: Charge;
  payment: DetectedPayment;
  /**
   * The payment the API recorded, if it had before this screen opened: the
   * watcher only finds it again, maybe on another device or much later.
   */
  recorded?: RecordedPayment;
  onDone: () => void;
};

function receivedAt(timestamp: number): string {
  const today =
    new Date().toDateString() === new Date(timestamp).toDateString();
  return today
    ? m.merchant_charge_paid_received_at({ time: formatTime(timestamp) })
    : m.merchant_charge_paid_received_on({ date: formatDateTime(timestamp) });
}

export function ChargePaid({
  charge,
  payment,
  recorded,
  onDone,
}: ChargePaidProps) {
  const { amount, message } = charge.request;
  // Its time only if it's this payment: two transfers can name the charge.
  const paidAt =
    recorded?.signature === payment.signature ? recorded.paidAt : undefined;

  return (
    <Empty className="m-auto flex-none gap-8 p-0">
      <EmptyHeader className="max-w-md gap-3">
        <EmptyMedia className="mb-4">
          <IconCircle tone="success-solid" size="xl">
            <CheckIcon strokeWidth={3} />
          </IconCircle>
        </EmptyMedia>
        <h1 className="text-4xl font-bold tracking-tight text-success">
          {m.merchant_charge_paid_title()}
        </h1>
        <Amount size="xl" className="my-1">
          {formatEuros(amount, PAYMENT_TOKEN.decimals)}
        </Amount>
        {message && <p className="text-lg wrap-break-word">{message}</p>}
        <p className="text-sm text-muted-foreground">
          {receivedAt(paidAt ?? payment.detectedAt)}
        </p>
      </EmptyHeader>
      <EmptyContent className="max-w-sm gap-4">
        <Button size="xl" className="w-full" onClick={onDone}>
          <QrCodeIcon />
          {m.merchant_new_charge()}
        </Button>
        <Button
          variant="secondary"
          size="xl"
          className="w-full"
          nativeButton={false}
          render={<Link to="/sales" replace />}
        >
          <ReceiptTextIcon />
          {m.merchant_sales_view()}
        </Button>
        {import.meta.env.DEV && (
          <a
            href={getExplorerTransactionUrl(payment.signature)}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "link" })}
          >
            {m.view_in_explorer()}
            <ExternalLinkIcon aria-hidden />
          </a>
        )}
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
