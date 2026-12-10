import { StoreIcon } from "lucide-react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { Button } from "@repo/ui/components/button";
import { DetailList, DetailRow } from "@repo/ui/components/detail-list";
import { EmptyMedia } from "@repo/ui/components/empty";
import { Spinner } from "@repo/ui/components/spinner";
import { VerifiedIcon } from "@repo/ui/components/verified-icon";

import { CloseButton, FlowScreen } from "#/components/flow-screen";
import type { PayableCharge } from "#/features/pay/utils/payable-charge";
import { formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import { shortenAddress } from "#/utils/shorten-address";

type PaymentConfirmationProps = {
  charge: PayableCharge;
  /** The payment token balance, while it's known. */
  balance: bigint | undefined;
  paying: boolean;
  onPay: () => void;
  onCancel: () => void;
};

function format(amount: bigint) {
  return formatEuros(amount, PAYMENT_TOKEN.decimals);
}

/** Who gets how much, and the one button that pays. */
export function PaymentConfirmation({
  charge,
  balance,
  paying,
  onPay,
  onCancel,
}: PaymentConfirmationProps) {
  const { amount, message, recipient } = charge.request;

  return (
    <FlowScreen
      title={m.wallet_confirm_title()}
      leading={<CloseButton onClick={onCancel} disabled={paying} />}
      spacing="gap-10 pt-8"
      actions={
        <>
          <Button size="xl" disabled={paying} onClick={onPay}>
            {paying && <Spinner />}
            {paying
              ? m.wallet_confirm_paying()
              : m.wallet_confirm_pay_amount({ amount: format(amount) })}
          </Button>
          <Button
            variant="ghost"
            size="xl"
            className="text-primary"
            disabled={paying}
            onClick={onCancel}
          >
            {m.cancel()}
          </Button>
        </>
      }
    >
      <section className="flex flex-col items-center text-center">
        <EmptyMedia
          variant="icon"
          aria-hidden
          className="size-20 rounded-full bg-secondary text-primary [&_svg:not([class*='size-'])]:size-9"
        >
          <StoreIcon />
        </EmptyMedia>
        <h2 className="mt-2 flex items-center gap-1.5 text-xl font-semibold tracking-tight">
          <span className="wrap-anywhere">{charge.merchant.name}</span>
          <VerifiedIcon label={m.wallet_confirm_name_verified()} />
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {m.wallet_confirm_name_verified()}
        </p>
      </section>
      <section className="flex flex-col items-center text-center">
        <p className="text-6xl leading-none font-semibold tracking-tight tabular-nums">
          {format(amount)}
        </p>
        {message && (
          <p className="mt-3 wrap-break-word text-muted-foreground">
            {message}
          </p>
        )}
      </section>
      <DetailList>
        {balance !== undefined && (
          <>
            <DetailRow label={m.wallet_confirm_balance_now()}>
              <span className="tabular-nums">{format(balance)}</span>
            </DetailRow>
            <DetailRow label={m.wallet_confirm_balance_after()}>
              {balance >= amount ? (
                <span className="font-semibold tabular-nums">
                  {format(balance - amount)}
                </span>
              ) : (
                <span className="text-destructive">
                  {m.wallet_confirm_balance_short()}
                </span>
              )}
            </DetailRow>
          </>
        )}
        <DetailRow label={m.wallet_confirm_address()}>
          <span className="font-mono text-sm" title={recipient}>
            {shortenAddress(recipient, 6)}
          </span>
        </DetailRow>
      </DetailList>
    </FlowScreen>
  );
}
