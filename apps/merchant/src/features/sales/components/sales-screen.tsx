import { CircleAlertIcon } from "lucide-react";

import { Alert, AlertDescription } from "@repo/ui/components/alert";
import { Button } from "@repo/ui/components/button";

import type { ChargeStatus } from "#/api/charge-schemas";
import { PageTitle } from "#/components/page-title";
import { useCharges } from "#/features/sales/api/get-charges";
import { useChargesTotals } from "#/features/sales/api/get-charges-totals";
import { SalesFilters } from "#/features/sales/components/sales-filters";
import { SalesList } from "#/features/sales/components/sales-list";
import { SalesSummary } from "#/features/sales/components/sales-summary";
import type { Period } from "#/features/sales/utils/period";
import { m } from "#/paraglide/messages.js";

type SalesScreenProps = {
  period: Period;
  /** Every status when absent. */
  status: ChargeStatus | undefined;
  onPeriodChange: (period: Period) => void;
  onStatusChange: (status: ChargeStatus | undefined) => void;
};

export function SalesScreen({
  period,
  status,
  onPeriodChange,
  onStatusChange,
}: SalesScreenProps) {
  const totals = useChargesTotals(period);
  const charges = useCharges(period, status);
  // A failed "Load more" says so next to its button instead.
  const listFailed = charges.isError && !charges.isFetchNextPageError;

  function retry() {
    if (totals.isError) void totals.refetch();
    if (listFailed) void charges.refetch();
  }

  return (
    <>
      <PageTitle>{m.merchant_sales_title()}</PageTitle>
      <SalesSummary
        period={period}
        totals={totals.data}
        isPending={totals.isPending}
      />
      <SalesFilters
        period={period}
        status={status}
        onPeriodChange={onPeriodChange}
        onStatusChange={onStatusChange}
      />
      {(totals.isError || listFailed) && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CircleAlertIcon className="size-4 shrink-0" />
              {m.merchant_sales_load_error()}
            </span>
            <Button variant="destructive-outline" size="lg" onClick={retry}>
              {m.retry()}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      <SalesList
        period={period}
        pages={charges.data?.pages}
        isPending={charges.isPending}
        hasNextPage={charges.hasNextPage}
        isLoadingMore={charges.isFetchingNextPage}
        loadMoreFailed={charges.isFetchNextPageError}
        onLoadMore={() => void charges.fetchNextPage()}
      />
    </>
  );
}
