import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { Button } from "@repo/ui/components/button";
import { Card, CardContent } from "@repo/ui/components/card";
import { CopyButton } from "@repo/ui/components/copy-button";

import { PaymentStatus } from "#/features/charge/components/payment-status";
import { useRemainingMs } from "#/features/charge/hooks/use-remaining-ms";
import type { Charge } from "#/features/charge/utils/charge";
import { formatCountdown } from "#/features/charge/utils/countdown";
import { formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

type ChargeQrProps = {
  charge: Charge;
  status: "waiting" | "checking" | "error";
  onRetry: () => void;
  onCancel: () => Promise<void>;
};

/**
 * The charge for the student to scan. Phones stack it; large screens put the
 * QR on the right and the amount, status and cancel on the left.
 */
export function ChargeQr({ charge, status, onRetry, onCancel }: ChargeQrProps) {
  const { amount, message } = charge.request;
  const [cancelling, setCancelling] = useState(false);
  const remaining = useRemainingMs(charge.expiresAt);

  return (
    <div className="m-auto grid w-full max-w-4xl items-center gap-6 lg:grid-cols-2 lg:gap-x-16">
      <section className="flex flex-col items-center gap-2 text-center">
        <h1 className="text-sm font-medium text-muted-foreground">
          {m.merchant_charge_amount_to_pay()}
        </h1>
        <p className="text-6xl font-semibold tracking-tight tabular-nums sm:text-7xl">
          {formatEuros(amount, PAYMENT_TOKEN.decimals)}
        </p>
        {message && <p className="text-lg wrap-break-word">{message}</p>}
      </section>
      <Card className="w-full max-w-sm justify-self-center lg:col-start-2 lg:row-span-3 lg:row-start-1">
        <CardContent className="flex flex-col items-center gap-4">
          {/* Always black on white: many phone cameras can't read an inverted QR. */}
          <div className="w-full max-w-72 rounded-xl bg-white p-2">
            <QRCodeSVG
              value={charge.link}
              title={m.merchant_charge_qr_title()}
              level="M"
              marginSize={2}
              bgColor="#ffffff"
              fgColor="#000000"
              className="size-full"
            />
          </div>
          <p className="text-sm font-medium">{m.merchant_charge_scan_hint()}</p>
        </CardContent>
      </Card>
      <div className="flex flex-col items-center gap-3 text-center">
        <PaymentStatus status={status} onRetry={onRetry} />
        <div className="flex flex-wrap items-center justify-center gap-x-2 text-sm text-muted-foreground">
          <span className="tabular-nums">
            {m.merchant_charge_expires_in({
              time: formatCountdown(remaining),
            })}
          </span>
          <span aria-hidden>·</span>
          <CopyButton
            variant="link"
            className="px-1"
            value={charge.link}
            label={m.merchant_charge_qr_copy_link()}
            copied={m.merchant_charge_qr_link_copied()}
            failed={m.merchant_charge_qr_link_copy_failed()}
          >
            {m.merchant_charge_qr_copy_link()}
          </CopyButton>
        </div>
      </div>
      {/* Not while checking: it would discard a charge that's being paid. */}
      <Button
        variant="outline"
        size="xl"
        className="w-full max-w-sm justify-self-center border-destructive/40 text-destructive hover:bg-destructive-muted hover:text-destructive"
        disabled={cancelling || status === "checking"}
        onClick={() => {
          void (async () => {
            setCancelling(true);
            await onCancel();
            setCancelling(false);
          })();
        }}
      >
        {m.merchant_charge_cancel()}
      </Button>
    </div>
  );
}
