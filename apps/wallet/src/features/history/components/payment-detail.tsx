import { CircleCheckIcon, ExternalLinkIcon, StoreIcon } from "lucide-react";

import { getExplorerTransactionUrl } from "@repo/payments/explorer";
import { Amount } from "@repo/ui/components/amount";
import { Badge } from "@repo/ui/components/badge";
import { buttonVariants } from "@repo/ui/components/button";
import { CopyButton } from "@repo/ui/components/copy-button";
import { DetailList, DetailRow } from "@repo/ui/components/detail-list";
import { IconCircle } from "@repo/ui/components/icon-circle";
import { VerifiedIcon } from "@repo/ui/components/verified-icon";
import { cn } from "@repo/ui/lib/utils";

import { BackLink, FlowScreen } from "#/components/flow-screen";
import {
  NotChargedBadge,
  UnconfirmedBadge,
} from "#/components/unconfirmed-badge";
import { formatSpent } from "#/features/history/utils/format-spent";
import { formatDateAndTime } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import type { HistoryPayment } from "#/stores/sent-payments";
import { shortenAddress } from "#/utils/shorten-address";

/** One payment of the history: only what this device recorded when paying. */
export function PaymentDetail({ payment }: { payment: HistoryPayment }) {
  const { details, confirmed, outcome } = payment;

  return (
    <FlowScreen
      title={m.wallet_payment_title()}
      leading={<BackLink to="/history" />}
      actions={
        <a
          href={getExplorerTransactionUrl(payment.signature)}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "outline", size: "xl" })}
        >
          {m.view_in_explorer()}
          <ExternalLinkIcon />
        </a>
      }
    >
      <section className="flex flex-col items-center gap-2 text-center">
        <IconCircle size="lg">
          <StoreIcon />
        </IconCircle>
        <h2 className="flex items-center gap-1.5 text-lg font-semibold">
          <span className="wrap-anywhere">{details.merchantName}</span>
          <VerifiedIcon
            label={m.wallet_confirm_name_verified()}
            className="size-4.5"
          />
        </h2>
        <Amount
          size="lg"
          className={cn(
            "my-1",
            outcome && "text-muted-foreground line-through",
          )}
        >
          {formatSpent(details.amount)}
        </Amount>
        {confirmed ? (
          <Badge variant="success" size="lg">
            <CircleCheckIcon />
            {m.wallet_payment_paid()}
          </Badge>
        ) : outcome ? (
          <>
            <NotChargedBadge />
            <p className="text-sm text-pretty text-muted-foreground">
              {m.wallet_payment_not_charged_description()}
            </p>
          </>
        ) : (
          <>
            <UnconfirmedBadge />
            <p className="text-sm text-pretty text-muted-foreground">
              {m.wallet_payment_failure_unknown()}
            </p>
          </>
        )}
      </section>
      <DetailList>
        <DetailRow label={m.wallet_payment_date()}>
          {formatDateAndTime(details.sentAt)}
        </DetailRow>
        {details.message && (
          <DetailRow label={m.wallet_payment_concept()}>
            {details.message}
          </DetailRow>
        )}
        <DetailRow label={m.wallet_payment_transaction()}>
          <span className="font-mono text-sm" title={payment.signature}>
            {shortenAddress(payment.signature, 6)}
          </span>
          <CopyButton
            className="text-primary"
            value={payment.signature}
            label={m.wallet_payment_copy_transaction()}
            copied={m.wallet_payment_transaction_copied()}
            failed={m.wallet_payment_transaction_copy_failed()}
          />
        </DetailRow>
      </DetailList>
    </FlowScreen>
  );
}
