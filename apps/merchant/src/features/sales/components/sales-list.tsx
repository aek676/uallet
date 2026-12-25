import { Link } from "@tanstack/react-router";
import { ChevronRightIcon, ReceiptTextIcon } from "lucide-react";
import type { ReactNode } from "react";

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
import { Skeleton } from "@repo/ui/components/skeleton";
import { Spinner } from "@repo/ui/components/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui/components/table";
import { cn } from "@repo/ui/lib/utils";

import type { StoredCharge } from "#/api/charge-schemas";
import type { ChargesPage } from "#/features/sales/api/get-charges";
import { SaleStatusBadge } from "#/features/sales/components/sale-status-badge";
import type { Period } from "#/features/sales/utils/period";
import { formatDayTime, formatEuros, formatTime } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

function SalesTable({ children }: { children: ReactNode }) {
  return (
    <Card className="w-full gap-0 py-0">
      <Table>
        <TableHeader className="bg-muted/50 text-xs max-lg:sr-only">
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-4 text-muted-foreground max-lg:hidden">
              {m.merchant_sales_column_time()}
            </TableHead>
            <TableHead className="px-4 text-muted-foreground">
              {m.merchant_sales_column_concept()}
            </TableHead>
            <TableHead className="px-4 text-right text-muted-foreground">
              {m.merchant_sales_column_amount()}
            </TableHead>
            <TableHead className="px-4 text-muted-foreground max-lg:hidden">
              {m.merchant_sales_status_label()}
            </TableHead>
            <TableHead className="max-lg:hidden" />
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </Card>
  );
}

type SaleRowProps = {
  charge: StoredCharge;
  period: Period;
};

function SaleRow({ charge, period }: SaleRowProps) {
  const createdAt = Date.parse(charge.createdAt);
  const time =
    period === "today" ? formatTime(createdAt) : formatDayTime(createdAt);

  return (
    <TableRow className="transform-[translate(0)]">
      <TableCell className="px-4 py-3.5 text-muted-foreground tabular-nums max-lg:hidden">
        {time}
      </TableCell>
      {/* Takes what the others leave, and truncates there. */}
      <TableCell className="w-full max-w-0 px-4 py-3.5">
        <span className="mb-1 block text-xs text-muted-foreground tabular-nums lg:hidden">
          {time}
        </span>
        <Link
          to="/charges/$reference"
          params={{ reference: charge.reference }}
          className={cn(
            "block truncate text-base outline-none after:absolute after:inset-0 focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50 focus-visible:after:ring-inset lg:text-sm",
            !charge.concept && "text-muted-foreground",
          )}
        >
          {charge.concept || m.merchant_sales_no_concept()}
        </Link>
      </TableCell>
      <TableCell className="px-4 py-3.5 text-right text-base font-semibold tabular-nums lg:text-sm">
        {formatEuros(BigInt(charge.amount), PAYMENT_TOKEN.decimals)}
        <SaleStatusBadge
          status={charge.status}
          className="mt-1 ml-auto flex lg:hidden"
        />
      </TableCell>
      <TableCell className="px-4 py-3.5 max-lg:hidden">
        <SaleStatusBadge status={charge.status} className="flex" />
      </TableCell>
      <TableCell className="pr-4 max-lg:hidden">
        <ChevronRightIcon
          aria-hidden
          className="size-4 text-muted-foreground"
        />
      </TableCell>
    </TableRow>
  );
}

const SKELETON_ROWS = [0, 1, 2, 3, 4];

function SalesSkeleton() {
  return (
    <>
      <output className="sr-only">{m.loading()}</output>
      <div aria-hidden className="w-full">
        <SalesTable>
          {SKELETON_ROWS.map((row) => (
            <TableRow key={row} className="hover:bg-transparent">
              <TableCell className="px-4 py-3.5 max-lg:hidden">
                <Skeleton className="h-5 w-12" />
              </TableCell>
              <TableCell className="w-full px-4 py-3.5">
                <Skeleton className="mb-1 h-4 w-12 lg:hidden" />
                <Skeleton className="h-6 w-32 lg:h-5" />
              </TableCell>
              <TableCell className="px-4 py-3.5">
                <Skeleton className="ml-auto h-6 w-12 lg:h-5" />
                <Skeleton className="mt-1 ml-auto h-5 w-16 lg:hidden" />
              </TableCell>
              <TableCell className="px-4 py-3.5 max-lg:hidden">
                <Skeleton className="h-5 w-16" />
              </TableCell>
              <TableCell className="pr-4 max-lg:hidden">
                <div className="size-4" />
              </TableCell>
            </TableRow>
          ))}
        </SalesTable>
      </div>
    </>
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
      <SalesTable>
        {charges.map((charge) => (
          <SaleRow key={charge.reference} charge={charge} period={period} />
        ))}
      </SalesTable>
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
