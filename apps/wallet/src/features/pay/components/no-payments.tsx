import { ReceiptTextIcon } from "lucide-react";

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@repo/ui/components/empty";

import { m } from "#/paraglide/messages.js";

/** In place of the payment list while this device hasn't paid anything. */
export function NoPayments() {
  return (
    <Empty className="border border-dashed py-8">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ReceiptTextIcon />
        </EmptyMedia>
        <EmptyTitle>{m.wallet_history_empty_title()}</EmptyTitle>
        <EmptyDescription>
          {m.wallet_history_empty_description()}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
