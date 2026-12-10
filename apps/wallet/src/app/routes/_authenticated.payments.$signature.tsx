import { createFileRoute } from "@tanstack/react-router";
import { CircleCheckIcon, ExternalLinkIcon, StoreIcon } from "lucide-react";

import { getExplorerTransactionUrl } from "@repo/payments/explorer";
import { Badge } from "@repo/ui/components/badge";
import { buttonVariants } from "@repo/ui/components/button";
import { CopyButton } from "@repo/ui/components/copy-button";
import { DetailList, DetailRow } from "@repo/ui/components/detail-list";
import { EmptyMedia } from "@repo/ui/components/empty";
import { VerifiedIcon } from "@repo/ui/components/verified-icon";

import { DeadEndScreen } from "#/components/dead-end-screen";
import { BackLink, FlowScreen } from "#/components/flow-screen";
import { UnconfirmedBadge } from "#/features/pay/components/payment-list";
import { usePaymentHistory } from "#/features/pay/hooks/use-payment-history";
import { formatSpent } from "#/features/pay/utils/format-spent";
import { formatDateAndTime } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import { shortenAddress } from "#/utils/shorten-address";

/** One payment of the history: only what this device recorded when paying. */
export const Route = createFileRoute("/_authenticated/payments/$signature")({
  component: PaymentDetail,
});

function PaymentDetail() {
  const { signature } = Route.useParams();
  const payment = usePaymentHistory().find(
    (sent) => sent.signature === signature,
  );

  if (!payment) {
    return (
      <DeadEndScreen
        title={m.wallet_payment_not_found_title()}
        description={m.wallet_payment_not_found_description()}
      />
    );
  }

  const { details, confirmed } = payment;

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
        <EmptyMedia
          variant="icon"
          aria-hidden
          className="size-16 rounded-full bg-secondary text-primary [&_svg:not([class*='size-'])]:size-7"
        >
          <StoreIcon />
        </EmptyMedia>
        <h2 className="flex items-center gap-1.5 text-lg font-semibold">
          {details?.merchantName ?? m.wallet_payment_title()}
          {details && (
            <VerifiedIcon
              label={m.wallet_confirm_name_verified()}
              className="size-4.5"
            />
          )}
        </h2>
        {details && (
          <p className="my-1 text-5xl leading-none font-semibold tracking-tight tabular-nums">
            {formatSpent(details.amount)}
          </p>
        )}
        {confirmed ? (
          <Badge className="h-7 gap-1.5 bg-success-muted px-3 text-sm text-success">
            <CircleCheckIcon />
            {m.wallet_payment_paid()}
          </Badge>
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
        {details && (
          <DetailRow label={m.wallet_payment_date()}>
            {formatDateAndTime(details.sentAt)}
          </DetailRow>
        )}
        {details?.message && (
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
