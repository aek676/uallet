import { createFileRoute } from "@tanstack/react-router";

import { SalesScreen } from "#/features/sales/components/sales-screen";
import { salesSearchSchema } from "#/features/sales/utils/sales-search";

export const Route = createFileRoute("/_authenticated/_shell/sales")({
  validateSearch: salesSearchSchema,
  component: Sales,
});

function Sales() {
  const { period = "today", status } = Route.useSearch();
  const navigate = Route.useNavigate();

  // A filter isn't a new screen: back leaves Sales, and the page doesn't jump.
  function filter(change: Partial<ReturnType<typeof Route.useSearch>>) {
    void navigate({
      search: (search) => ({ ...search, ...change }),
      replace: true,
      resetScroll: false,
    });
  }

  return (
    <SalesScreen
      period={period}
      status={status}
      onPeriodChange={(next) => {
        filter({ period: next === "today" ? undefined : next });
      }}
      onStatusChange={(next) => {
        filter({ status: next });
      }}
    />
  );
}
