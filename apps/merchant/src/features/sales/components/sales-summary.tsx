import { PAYMENT_TOKEN } from "@repo/payments/config";
import { Skeleton } from "@repo/ui/components/skeleton";
import { Stat, Stats } from "@repo/ui/components/stats";

import type { ChargesTotals } from "#/features/sales/api/get-charges-totals";
import type { Period } from "#/features/sales/utils/period";
import { formatEuros } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

const RECEIVED = {
  today: m.merchant_sales_received_today,
  week: m.merchant_sales_received_week,
  month: m.merchant_sales_received_month,
} satisfies Record<Period, () => string>;

function euros(units: bigint): string {
  return formatEuros(units, PAYMENT_TOKEN.decimals);
}

type SalesSummaryProps = {
  period: Period;
  totals: ChargesTotals | undefined;
  isPending: boolean;
};

export function SalesSummary({ period, totals, isPending }: SalesSummaryProps) {
  // Without totals: still loading, or they couldn't be read.
  const missing = isPending ? <Skeleton className="h-[0.8em] w-20" /> : "—";
  const received = totals && BigInt(totals.received);
  const payments = totals?.payments;

  return (
    <Stats>
      <Stat label={RECEIVED[period]()}>
        {received === undefined ? missing : euros(received)}
      </Stat>
      <Stat label={m.merchant_sales_payments()}>{payments ?? missing}</Stat>
      <Stat label={m.merchant_sales_average()}>
        {received === undefined || payments === undefined
          ? missing
          : payments === 0
            ? "—"
            : euros(received / BigInt(payments))}
      </Stat>
    </Stats>
  );
}
