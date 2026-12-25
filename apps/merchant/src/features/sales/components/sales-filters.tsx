import { FilterGroup } from "@repo/ui/components/filter-group";

import type { ChargeStatus } from "#/api/charge-schemas";
import { STATUS_LABELS } from "#/features/sales/components/sale-status-badge";
import { type Period, PERIODS } from "#/features/sales/utils/period";
import { m } from "#/paraglide/messages.js";

const PERIOD_LABELS = {
  today: m.merchant_sales_period_today,
  week: m.merchant_sales_period_week,
  month: m.merchant_sales_period_month,
} satisfies Record<Period, () => string>;

const STATUSES = [
  "all",
  "paid",
  "pending",
  "cancelled",
  "expired",
] as const satisfies readonly (ChargeStatus | "all")[];

type SalesFiltersProps = {
  period: Period;
  status: ChargeStatus | undefined;
  onPeriodChange: (period: Period) => void;
  onStatusChange: (status: ChargeStatus | undefined) => void;
};

export function SalesFilters({
  period,
  status,
  onPeriodChange,
  onStatusChange,
}: SalesFiltersProps) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center md:justify-between">
      <FilterGroup
        variant="segmented"
        label={m.merchant_sales_period_label()}
        options={PERIODS.map((value) => ({
          value,
          label: PERIOD_LABELS[value](),
        }))}
        value={period}
        onValueChange={onPeriodChange}
      />
      <FilterGroup
        variant="chips"
        label={m.merchant_sales_status_label()}
        options={STATUSES.map((value) => ({
          value,
          label:
            value === "all"
              ? m.merchant_sales_status_all()
              : STATUS_LABELS[value](),
        }))}
        value={status ?? "all"}
        onValueChange={(next) => {
          onStatusChange(next === "all" ? undefined : next);
        }}
        // On a phone the row scrolls to the screen's edges, past the page's padding.
        className="-mx-4 px-4 sm:-mx-6 sm:px-6 md:mx-0 md:px-0"
      />
    </div>
  );
}
