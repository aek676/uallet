import type { Signature } from "@solana/kit";
import { CheckIcon, ExternalLinkIcon } from "lucide-react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { getExplorerTransactionUrl } from "@repo/payments/explorer";
import { Amount } from "@repo/ui/components/amount";
import { DetailList, DetailRow } from "@repo/ui/components/detail-list";
import { VerifiedIcon } from "@repo/ui/components/verified-icon";

import { CloseButton, HomeLink } from "#/components/flow-screen";
import { ResultScreen } from "#/components/result-screen";
import type { PayableCharge } from "#/features/pay/utils/payable-charge";
import { formatDuration, formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import { type PaymentTiming, totalMs } from "#/stores/payment-timings";
import { shortenAddress } from "#/utils/shorten-address";

type PaymentSuccessProps = {
  charge: PayableCharge;
  signature: Signature;
  timing: PaymentTiming | null;
  onDone: () => void;
};

export function PaymentSuccess({
  charge,
  signature,
  timing,
  onDone,
}: PaymentSuccessProps) {
  const { amount, message } = charge.request;

  return (
    <ResultScreen
      tone="success"
      icon={<CheckIcon />}
      title={m.wallet_success_title()}
      // It replaces the confirmation screen without moving the focus.
      announce="status"
      titleClassName="text-success"
      leading={<CloseButton onClick={onDone} />}
      description={
        <>
          <Amount size="xl" render={<span />} className="my-1 text-foreground">
            {formatEuros(amount, PAYMENT_TOKEN.decimals)}
          </Amount>
          <span className="flex items-center justify-center gap-1.5 text-base text-foreground">
            <span className="min-w-0 wrap-anywhere">
              {m.wallet_success_to({ merchant: charge.merchant.name })}
            </span>
            <VerifiedIcon
              label={m.wallet_confirm_name_verified()}
              className="size-4.5"
            />
          </span>
          {timing && (
            <span className="text-sm">
              {m.wallet_success_duration({
                duration: formatDuration(totalMs(timing)),
              })}
            </span>
          )}
        </>
      }
      actions={<HomeLink>{m.wallet_success_done()}</HomeLink>}
    >
      {(message || import.meta.env.DEV) && (
        <DetailList>
          {message && (
            <DetailRow label={m.wallet_payment_concept()}>{message}</DetailRow>
          )}
          {import.meta.env.DEV && (
            <DetailRow label={m.wallet_payment_code()}>
              <a
                href={getExplorerTransactionUrl(signature)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-sm text-primary underline-offset-4 hover:underline"
              >
                {shortenAddress(signature, 6)}
                <ExternalLinkIcon aria-hidden className="size-3.5" />
                <span className="sr-only">{m.view_in_explorer()}</span>
              </a>
            </DetailRow>
          )}
        </DetailList>
      )}
    </ResultScreen>
  );
}
