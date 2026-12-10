import type { ReactNode } from "react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { DetailList, DetailRow } from "@repo/ui/components/detail-list";
import { VerifiedIcon } from "@repo/ui/components/verified-icon";

import type { PayableCharge } from "#/features/pay/utils/payable-charge";
import { formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

type ChargeDetailsProps = {
  charge: PayableCharge;
  /** More rows after the charge's own, such as its status. */
  children?: ReactNode;
};

/** Who, how much and what for: the charge on a result screen. */
export function ChargeDetails({ charge, children }: ChargeDetailsProps) {
  const { amount, message } = charge.request;

  return (
    <DetailList>
      <DetailRow label={m.wallet_charge_merchant()}>
        <span className="wrap-anywhere">{charge.merchant.name}</span>
        <VerifiedIcon
          label={m.wallet_confirm_name_verified()}
          className="size-4.5"
        />
      </DetailRow>
      <DetailRow label={m.wallet_charge_amount()}>
        <span className="tabular-nums">
          {formatEuros(amount, PAYMENT_TOKEN.decimals)}
        </span>
      </DetailRow>
      {message && (
        <DetailRow label={m.wallet_payment_concept()}>{message}</DetailRow>
      )}
      {children}
    </DetailList>
  );
}
