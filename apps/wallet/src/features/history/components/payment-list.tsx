import { Link } from "@tanstack/react-router";
import { StoreIcon } from "lucide-react";

import { Card } from "@repo/ui/components/card";
import { IconCircle } from "@repo/ui/components/icon-circle";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@repo/ui/components/item";
import { VerifiedIcon } from "@repo/ui/components/verified-icon";
import { cn } from "@repo/ui/lib/utils";

import {
  NotChargedBadge,
  UnconfirmedBadge,
} from "#/components/unconfirmed-badge";
import { formatSpent } from "#/features/history/utils/format-spent";
import { formatDay, formatTime } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import type { HistoryPayment } from "#/stores/sent-payments";

type PaymentRowProps = {
  payment: HistoryPayment;
  /** `time` under a day's heading; `day` ("Yesterday 16:15") in a flat list. */
  when: "time" | "day";
};

function PaymentRow({ payment, when }: PaymentRowProps) {
  const { details } = payment;
  const time =
    when === "time"
      ? formatTime(details.sentAt)
      : `${formatDay(details.sentAt)} ${formatTime(details.sentAt)}`;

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
      <ItemMedia>
        <IconCircle size="md">
          <StoreIcon />
        </IconCircle>
      </ItemMedia>
      <ItemContent className="min-w-0 gap-0.5">
        <ItemTitle className="w-full text-[0.9375rem] font-semibold">
          <span className="truncate">{details.merchantName}</span>
          <VerifiedIcon
            label={m.wallet_confirm_name_verified()}
            className="size-4"
          />
          {payment.outcome ? (
            <NotChargedBadge />
          ) : (
            !payment.confirmed && <UnconfirmedBadge />
          )}
        </ItemTitle>
        <ItemDescription className="truncate">
          {[details.message, time].filter(Boolean).join(" · ")}
        </ItemDescription>
      </ItemContent>
      <ItemActions
        className={cn(
          "pl-1 text-[0.9375rem] font-semibold whitespace-nowrap tabular-nums",
          payment.outcome && "text-muted-foreground line-through",
        )}
      >
        {formatSpent(details.amount)}
      </ItemActions>
    </Item>
  );
}

type PaymentListProps = {
  payments: readonly HistoryPayment[];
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
