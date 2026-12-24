import type { Address } from "@solana/kit";
import { Link } from "@tanstack/react-router";
import { QrCodeIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";

import { PAYMENT_TOKEN, SOLANA_NETWORK } from "@repo/payments/config";
import { Amount } from "@repo/ui/components/amount";
import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";
import { Skeleton } from "@repo/ui/components/skeleton";

import { usePaymentTokenBalance } from "#/features/balance/hooks/use-payment-token-balance";
import { formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

function LoadError({
  message,
  retrying,
  onRetry,
}: {
  message: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 text-sm font-medium">
        <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
        {message}
      </span>
      <Button
        variant="secondary"
        size="sm"
        disabled={retrying}
        onClick={onRetry}
      >
        <RefreshCwIcon className={retrying ? "animate-spin" : undefined} />
        {m.retry()}
      </Button>
    </div>
  );
}

function TokenBalance({ owner }: { owner: Address }) {
  const { amount, error, refreshing, refresh } = usePaymentTokenBalance(owner);

  if (error) {
    return (
      <LoadError
        message={m.wallet_balance_load_failed()}
        retrying={refreshing}
        onRetry={refresh}
      />
    );
  }

  if (amount === undefined) {
    return <Skeleton className="h-12 w-44 bg-primary-foreground/20" />;
  }

  return (
    <Amount size="lg">{formatEuros(amount, PAYMENT_TOKEN.decimals)}</Amount>
  );
}

export function BalanceCard({ owner }: { owner: Address }) {
  return (
    <Card className="gap-5 rounded-2xl bg-primary py-6 text-primary-foreground shadow-sm ring-0">
      <CardHeader className="px-6">
        <CardTitle className="text-sm font-medium text-primary-foreground/75">
          {m.wallet_balance_title()}
        </CardTitle>
        <CardDescription className="sr-only">
          {m.wallet_token_on_network({
            token: PAYMENT_TOKEN.symbol,
            network: SOLANA_NETWORK.name,
          })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 px-6">
        <TokenBalance owner={owner} />
        <Button
          variant="on-primary"
          className="h-11 w-full rounded-xl font-semibold"
          nativeButton={false}
          render={<Link to="/receive" />}
        >
          <QrCodeIcon />
          {m.wallet_receive_title()}
        </Button>
      </CardContent>
    </Card>
  );
}
