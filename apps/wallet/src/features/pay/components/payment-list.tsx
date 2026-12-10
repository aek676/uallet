import { Link } from "@tanstack/react-router";
import { StoreIcon } from "lucide-react";

import { Badge } from "@repo/ui/components/badge";
import { Card } from "@repo/ui/components/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@repo/ui/components/item";
import { VerifiedIcon } from "@repo/ui/components/verified-icon";

import type { SentPayment } from "#/features/pay/stores/sent-payments";
import { formatSpent } from "#/features/pay/utils/format-spent";
import { formatDay, formatTime } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import { shortenAddress } from "#/utils/shorten-address";

/** A payment whose outcome we don't know: it may or may not have landed. */
export function UnconfirmedBadge() {
  return (
    <Badge className="bg-warning-muted text-warning">
      {m.wallet_payment_unconfirmed()}
    </Badge>
  );
}

type PaymentRowProps = {
  payment: SentPayment;
  /** `time` under a day's heading; `day` ("Yesterday 16:15") in a flat list. */
  when: "time" | "day";
};

function PaymentRow({ payment, when }: PaymentRowProps) {
  const { details } = payment;
  const time =
    details &&
    (when === "time"
      ? formatTime(details.sentAt)
      : `${formatDay(details.sentAt)} ${formatTime(details.sentAt)}`);

  return (
    <Item
      className="gap-3.5 rounded-none px-4 py-3.5 [a]:hover:bg-muted/60"
      render={
        <Link
          to="/payments/$signature"
          params={{ signature: payment.signature }}
        />
      }
    >
      <ItemMedia
        variant="icon"
        className="size-11 rounded-full bg-secondary text-primary [&_svg:not([class*='size-'])]:size-5"
      >
        <StoreIcon />
      </ItemMedia>
      <ItemContent className="min-w-0 gap-0.5">
        <ItemTitle className="w-full text-[0.9375rem] font-semibold">
          <span className="truncate">
            {details?.merchantName ?? m.wallet_payment_title()}
          </span>
          {details && (
            <VerifiedIcon
              label={m.wallet_confirm_name_verified()}
              className="size-4"
            />
          )}
          {!payment.confirmed && <UnconfirmedBadge />}
        </ItemTitle>
        <ItemDescription className="truncate">
          {details
            ? [details.message, time].filter(Boolean).join(" · ")
            : shortenAddress(payment.signature, 6)}
        </ItemDescription>
      </ItemContent>
      {details && (
        <ItemActions className="pl-1 text-[0.9375rem] font-semibold whitespace-nowrap tabular-nums">
          {formatSpent(details.amount)}
        </ItemActions>
      )}
    </Item>
  );
}

type PaymentListProps = {
  payments: readonly SentPayment[];
  when: PaymentRowProps["when"];
};

/** Payments in a card, each one leading to its detail. */
export function PaymentList({ payments, when }: PaymentListProps) {
  return (
    <Card className="gap-0 py-0">
      <ul className="divide-y">
        {payments.map((payment) => (
          <li key={payment.signature}>
            <PaymentRow payment={payment} when={when} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
