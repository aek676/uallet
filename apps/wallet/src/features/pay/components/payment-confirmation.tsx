import { RefreshCwIcon, StoreIcon } from "lucide-react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { Amount } from "@repo/ui/components/amount";
import { Button } from "@repo/ui/components/button";
import { DetailList, DetailRow } from "@repo/ui/components/detail-list";
import { IconCircle } from "@repo/ui/components/icon-circle";
import { Spinner } from "@repo/ui/components/spinner";
import { VerifiedIcon } from "@repo/ui/components/verified-icon";

import { CloseButton, FlowScreen } from "#/components/flow-screen";
import type { PayableCharge } from "#/features/pay/utils/payable-charge";
import { formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import { shortenAddress } from "#/utils/shorten-address";

/** The student's payment token balance, as `/pay` reads it. */
export type PayerBalance = {
  /** While it's known. */
  amount: bigint | undefined;
  /** Reading it failed or timed out. */
  failed: boolean;
  refreshing: boolean;
  refresh: () => void;
};

type PaymentConfirmationProps = {
  charge: PayableCharge;
  balance: PayerBalance;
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
        <IconCircle size="xl">
          <StoreIcon />
        </IconCircle>
        <h2 className="mt-2 flex items-center gap-1.5 text-xl font-semibold tracking-tight">
          <span className="wrap-anywhere">{charge.merchant.name}</span>
          <VerifiedIcon label={m.wallet_confirm_name_verified()} />
        </h2>
        {/* The icon already says it to screen readers. */}
        <p aria-hidden className="mt-1 text-sm text-muted-foreground">
          {m.wallet_confirm_name_verified()}
        </p>
      </section>
      <section className="flex flex-col items-center text-center">
        <Amount size="xl">{format(amount)}</Amount>
        {message && (
          <p className="mt-3 wrap-break-word text-muted-foreground">
            {message}
          </p>
        )}
      </section>
      <DetailList>
        {balance.failed && (
          // Paying doesn't need it: the transfer fails without enough funds.
          // A failed read may keep an older amount: it isn't shown.
          <DetailRow label={m.wallet_confirm_balance_now()}>
            <span className="text-muted-foreground">
              {m.wallet_balance_load_failed()}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-primary"
              aria-label={m.retry()}
              disabled={balance.refreshing}
              onClick={balance.refresh}
            >
              <RefreshCwIcon
                className={balance.refreshing ? "animate-spin" : undefined}
              />
            </Button>
          </DetailRow>
        )}
        {!balance.failed && balance.amount !== undefined && (
          <>
            <DetailRow label={m.wallet_confirm_balance_now()}>
              <span className="tabular-nums">{format(balance.amount)}</span>
            </DetailRow>
            {/* While paying, the balance may already be debited. */}
            {!paying && (
              <DetailRow label={m.wallet_confirm_balance_after()}>
                {balance.amount >= amount ? (
                  <span className="font-semibold tabular-nums">
                    {format(balance.amount - amount)}
                  </span>
                ) : (
                  <span className="text-destructive">
                    {m.wallet_confirm_balance_short()}
                  </span>
                )}
              </DetailRow>
            )}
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
