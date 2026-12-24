import { Link } from "@tanstack/react-router";
import { ChevronRightIcon, ReceiptTextIcon } from "lucide-react";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { Button } from "@repo/ui/components/button";
import { Card } from "@repo/ui/components/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@repo/ui/components/empty";
import { Item } from "@repo/ui/components/item";
import { Skeleton } from "@repo/ui/components/skeleton";
import { Spinner } from "@repo/ui/components/spinner";
import { cn } from "@repo/ui/lib/utils";

import type { StoredCharge } from "#/api/charge-schemas";
import type { ChargesPage } from "#/features/sales/api/get-charges";
import { SaleStatusBadge } from "#/features/sales/components/sale-status-badge";
import type { Period } from "#/features/sales/utils/period";
import { formatDayTime, formatEuros, formatTime } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

/**
 * The table's columns from `lg`: time, concept, amount, status, chevron. The
 * header and every row use the same, so they line up. The concept takes what
 * the others leave, so they're narrower until `xl`.
 */
const COLUMNS =
  "lg:grid-cols-[7.5rem_minmax(0,1fr)_4.5rem_6.5rem_1rem] lg:gap-x-4 lg:px-5 xl:grid-cols-[8.5rem_minmax(0,1fr)_7rem_9rem_1rem] xl:gap-x-6 xl:px-6";

/**
 * A row: two lines, or one of the table from `lg`. The side navigation leaves
 * a tablet as little room as a phone has.
 */
const ROW = cn(
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3.5",
  COLUMNS,
);

type SaleRowProps = {
  charge: StoredCharge;
  /** Today's charges need no day. */
  period: Period;
};

function SaleRow({ charge, period }: SaleRowProps) {
  const createdAt = Date.parse(charge.createdAt);

  return (
    <Item
      className={cn(
        ROW,
        "rounded-none focus-visible:ring-inset [a]:hover:bg-muted/60",
      )}
      render={
        <Link
          to="/charges/$reference"
          params={{ reference: charge.reference }}
        />
      }
    >
      <span className="text-xs text-muted-foreground tabular-nums max-lg:col-start-1 max-lg:row-start-1 lg:text-sm">
        {period === "today" ? formatTime(createdAt) : formatDayTime(createdAt)}
      </span>
      <span
        className={cn(
          "min-w-0 truncate text-base max-lg:col-start-1 max-lg:row-start-2 lg:text-sm",
          !charge.concept && "text-muted-foreground",
        )}
      >
        {charge.concept || m.merchant_sales_no_concept()}
      </span>
      <span className="justify-self-end text-base font-semibold whitespace-nowrap tabular-nums max-lg:col-start-2 max-lg:row-start-1 lg:text-sm">
        {formatEuros(BigInt(charge.amount), PAYMENT_TOKEN.decimals)}
      </span>
      <SaleStatusBadge
        status={charge.status}
        className="justify-self-end max-lg:col-start-2 max-lg:row-start-2 lg:justify-self-start"
      />
      <ChevronRightIcon
        aria-hidden
        className="size-4 text-muted-foreground max-lg:hidden"
      />
    </Item>
  );
}

const SKELETON_ROWS = [0, 1, 2, 3, 4];

function SalesSkeleton() {
  return (
    <output aria-label={m.loading()}>
      <Card className="gap-0 py-0">
        <ul className="divide-y">
          {SKELETON_ROWS.map((row) => (
            // As tall as a row, line by line.
            <li key={row} className={cn(ROW, "border border-transparent")}>
              <Skeleton className="h-4 w-12 max-lg:col-start-1 max-lg:row-start-1" />
              <Skeleton className="h-5 w-32 max-w-full max-lg:col-start-1 max-lg:row-start-2" />
              <Skeleton className="h-5 w-12 justify-self-end max-lg:col-start-2 max-lg:row-start-1" />
              <Skeleton className="h-5 w-16 justify-self-end max-lg:col-start-2 max-lg:row-start-2 lg:justify-self-start" />
            </li>
          ))}
        </ul>
      </Card>
    </output>
  );
}

function NoSales() {
  return (
    <Empty className="border border-dashed py-8">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ReceiptTextIcon />
        </EmptyMedia>
        <EmptyTitle>{m.merchant_sales_empty_title()}</EmptyTitle>
        <EmptyDescription>
          {m.merchant_sales_empty_description()}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

type SalesListProps = {
  period: Period;
  /** `undefined` until the first page arrives. */
  pages: readonly ChargesPage[] | undefined;
  isPending: boolean;
  hasNextPage: boolean;
  isLoadingMore: boolean;
  loadMoreFailed: boolean;
  onLoadMore: () => void;
};

export function SalesList({
  period,
  pages,
  isPending,
  hasNextPage,
  isLoadingMore,
  loadMoreFailed,
  onLoadMore,
}: SalesListProps) {
  // Without pages and not loading, it failed: the screen says so.
  if (!pages) return isPending ? <SalesSkeleton /> : null;
  const charges = pages.flatMap((page) => page.charges);
  if (charges.length === 0) return <NoSales />;

  return (
    <div className="flex flex-col items-center gap-3">
      <Card className="w-full gap-0 py-0">
        {/* Hidden from screen readers: each row's link already reads complete. */}
        <div
          aria-hidden
          className={cn(
            "hidden border border-transparent border-b-border bg-muted/50 px-4 py-3 text-xs font-semibold text-muted-foreground lg:grid",
            COLUMNS,
          )}
        >
          <span>{m.merchant_sales_column_time()}</span>
          <span>{m.merchant_sales_column_concept()}</span>
          <span className="justify-self-end">
            {m.merchant_sales_column_amount()}
          </span>
          <span>{m.merchant_sales_status_label()}</span>
        </div>
        <ul className="divide-y">
          {charges.map((charge) => (
            <li key={charge.reference}>
              <SaleRow charge={charge} period={period} />
            </li>
          ))}
        </ul>
      </Card>
      {hasNextPage && (
        <>
          <Button
            variant="outline"
            size="lg"
            disabled={isLoadingMore}
            onClick={onLoadMore}
          >
            {isLoadingMore && <Spinner />}
            {m.merchant_sales_load_more()}
          </Button>
          {loadMoreFailed && (
            <p role="alert" className="text-sm text-destructive">
              {m.merchant_sales_load_error()}
            </p>
          )}
        </>
      )}
    </div>
  );
}
