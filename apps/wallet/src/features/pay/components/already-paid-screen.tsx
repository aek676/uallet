import type { Signature } from "@solana/kit";
import { CheckCheckIcon, ExternalLinkIcon } from "lucide-react";

import { getExplorerTransactionUrl } from "@repo/payments/explorer";
import { Badge } from "@repo/ui/components/badge";
import { buttonVariants } from "@repo/ui/components/button";
import { DetailRow } from "@repo/ui/components/detail-list";

import { CloseButton, HomeLink } from "#/components/flow-screen";
import { ResultScreen } from "#/components/result-screen";
import { ChargeDetails } from "#/features/pay/components/charge-details";
import type { PayableCharge } from "#/features/pay/utils/payable-charge";
import { m } from "#/paraglide/messages.js";

type AlreadyPaidScreenProps = {
  charge: PayableCharge;
  /** The payment already on chain for this charge. */
  signature: Signature;
  onClose: () => void;
};

/** Paying again would charge twice: there's nothing else to do here. */
export function AlreadyPaidScreen({
  charge,
  signature,
  onClose,
}: AlreadyPaidScreenProps) {
  return (
    <ResultScreen
      tone="success"
      // It replaces the confirmation screen without moving the focus.
      announce="status"
      icon={<CheckCheckIcon />}
      title={m.wallet_already_paid_title()}
      description={<p>{m.wallet_confirm_already_paid()}</p>}
      leading={<CloseButton onClick={onClose} />}
      actions={
        <>
          <HomeLink>{m.wallet_go_home()}</HomeLink>
          {import.meta.env.DEV && (
            <a
              href={getExplorerTransactionUrl(signature)}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({
                variant: "ghost",
                size: "xl",
                className: "text-primary",
              })}
            >
              {m.wallet_confirm_view_payment()}
              <ExternalLinkIcon />
            </a>
          )}
        </>
      }
    >
      <ChargeDetails charge={charge}>
        <DetailRow label={m.wallet_payment_status()}>
          <Badge variant="success">{m.wallet_payment_paid()}</Badge>
        </DetailRow>
      </ChargeDetails>
    </ResultScreen>
  );
}
