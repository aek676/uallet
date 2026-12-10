import type { Address } from "@solana/kit";
import { RefreshCwIcon } from "lucide-react";

import { PAYMENT_TOKEN, SOLANA_NETWORK } from "@repo/payments/config";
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
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm text-destructive">{message}</span>
      <Button variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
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
    return <Skeleton className="h-10 w-40" />;
  }

  return (
    <p className="text-4xl font-semibold tabular-nums">
      {formatEuros(amount, PAYMENT_TOKEN.decimals)}
    </p>
  );
}

export function BalanceCard({ owner }: { owner: Address }) {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{m.wallet_balance_title()}</CardTitle>
        <CardDescription>
          {m.wallet_token_on_network({
            token: PAYMENT_TOKEN.symbol,
            network: SOLANA_NETWORK.name,
          })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <TokenBalance owner={owner} />
      </CardContent>
    </Card>
  );
}
