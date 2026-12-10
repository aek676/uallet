import { cn } from "cn";
import type * as React from "react";

import { Card } from "#components/card";

/** Label–value rows in a card, such as a payment's merchant, amount and concept. */
function DetailList({ className, ...props }: React.ComponentProps<"dl">) {
  return (
    <Card className="gap-0 py-0">
      <dl
        data-slot="detail-list"
        className={cn("flex flex-col divide-y px-4", className)}
        {...props}
      />
    </Card>
  );
}

function DetailRow({
  label,
  className,
  children,
  ...props
}: React.ComponentProps<"div"> & { label: React.ReactNode }) {
  return (
    <div
      data-slot="detail-row"
      className={cn(
        "flex min-h-13 items-center justify-between gap-4 py-3",
        className,
      )}
      {...props}
    >
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 items-center justify-end gap-1.5 text-right font-medium wrap-break-word">
        {children}
      </dd>
    </div>
  );
}

export { DetailList, DetailRow };
