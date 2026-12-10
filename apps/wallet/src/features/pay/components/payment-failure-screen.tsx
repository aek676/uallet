import {
  CircleAlertIcon,
  ClockIcon,
  ExternalLinkIcon,
  HourglassIcon,
  ServerOffIcon,
  ShieldAlertIcon,
  WalletIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { getExplorerTransactionUrl } from "@repo/payments/explorer";
import { Button, buttonVariants } from "@repo/ui/components/button";
import { DetailRow } from "@repo/ui/components/detail-list";

import { CloseButton } from "#/components/flow-screen";
import { ResultScreen } from "#/components/result-screen";
import { ChargeDetails } from "#/features/pay/components/charge-details";
import { UnconfirmedBadge } from "#/features/pay/components/payment-list";
import type { PayableCharge } from "#/features/pay/utils/payable-charge";
import {
  type PaymentFailure,
  paymentFailureMessage,
} from "#/features/pay/utils/payment-failure";
import { m } from "#/paraglide/messages.js";

type PaymentFailureScreenProps = {
  charge: PayableCharge;
  failure: PaymentFailure;
  /** `null` when paying again isn't safe: the charge may be paid already. */
  onRetry: (() => void) | null;
  onClose: () => void;
};

const SCREENS: Record<
  Exclude<PaymentFailure["kind"], "unknown">,
  { icon: ReactNode; title: () => string; retry: boolean }
> = {
  "no-funds": {
    icon: <WalletIcon />,
    title: m.wallet_failure_no_funds_title,
    retry: true,
  },
  busy: {
    icon: <ServerOffIcon />,
    title: m.wallet_failure_busy_title,
    retry: true,
  },
  "rate-limited": {
    icon: <HourglassIcon />,
    title: m.wallet_failure_rate_limited_title,
    retry: true,
  },
  failed: {
    icon: <CircleAlertIcon />,
    title: m.wallet_failure_failed_title,
    retry: true,
  },
  "not-payable": {
    icon: <ShieldAlertIcon />,
    title: m.wallet_cannot_pay_title,
    retry: false,
  },
};

/**
 * How a payment that didn't complete ended. "Unknown" is its own screen: the
 * money may have left, so it never offers to pay again.
 */
export function PaymentFailureScreen({
  charge,
  failure,
  onRetry,
  onClose,
}: PaymentFailureScreenProps) {
  const close = <CloseButton onClick={onClose} />;

  if (failure.kind === "unknown") {
    return (
      <ResultScreen
        tone="warning"
        icon={<ClockIcon />}
        title={m.wallet_failure_unknown_title()}
        description={<p>{m.wallet_failure_unknown_description()}</p>}
        leading={close}
        topBarTitle={m.wallet_failure_unknown_top_bar()}
        alert
        actions={
          <>
            <Button size="xl" onClick={onClose}>
              <WalletIcon />
              {m.wallet_check_balance()}
            </Button>
            <a
              href={getExplorerTransactionUrl(failure.signature)}
              target="_blank"
              rel="noreferrer"
              className={buttonVariants({
                variant: "ghost",
                size: "xl",
                className: "text-primary",
              })}
            >
              {m.view_in_explorer()}
              <ExternalLinkIcon />
            </a>
          </>
        }
      >
        <ChargeDetails charge={charge}>
          <DetailRow label={m.wallet_payment_status()}>
            <UnconfirmedBadge />
          </DetailRow>
        </ChargeDetails>
      </ResultScreen>
    );
  }

  const screen = SCREENS[failure.kind];
  const retry = screen.retry ? onRetry : null;

  return (
    <ResultScreen
      tone="destructive"
      icon={screen.icon}
      title={screen.title()}
      description={
        <>
          <p>{paymentFailureMessage(failure)}</p>
          <p>{m.wallet_failure_nothing_taken()}</p>
        </>
      }
      leading={close}
      alert
      actions={
        <>
          {retry && (
            <Button size="xl" onClick={retry}>
              {m.retry()}
            </Button>
          )}
          <Button
            variant={retry ? "ghost" : "default"}
            size="xl"
            className={retry ? "text-primary" : undefined}
            onClick={onClose}
          >
            {m.wallet_go_home()}
          </Button>
        </>
      }
    >
      <ChargeDetails charge={charge} />
    </ResultScreen>
  );
}
