import { cn } from "cn";
import type * as React from "react";

/**
 * A screen's headline figures, each a `Stat`. On a phone, one card: the first
 * figure large across it, then the others side by side under a divider. From
 * `md`, a card each, side by side and all alike.
 */
function Stats({ className, ...props }: React.ComponentProps<"dl">) {
  return (
    <dl
      data-slot="stats"
      className={cn(
        // `1fr` keeps the cards equal unless a figure needs more.
        "grid grid-cols-2 gap-x-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10 md:auto-cols-[1fr] md:grid-flow-col md:grid-cols-none md:gap-4 md:rounded-none md:bg-transparent md:p-0 md:ring-0",
        className,
      )}
      {...props}
    />
  );
}

type StatProps = Omit<React.ComponentProps<"div">, "children"> & {
  label: React.ReactNode;
  /** The figure, or a placeholder for it: its line keeps its height. */
  children: React.ReactNode;
};

function Stat({ label, children, className, ...props }: StatProps) {
  return (
    <div
      data-slot="stat"
      className={cn(
        // `justify-between` lines the figures up when a label wraps.
        "group/stat flex flex-col justify-between gap-1 max-md:first:col-span-2 max-md:first:mb-4 max-md:first:border-b max-md:first:pb-4 md:rounded-xl md:bg-card md:p-4 md:ring-1 md:ring-foreground/10 lg:p-5",
        className,
      )}
      {...props}
    >
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="flex h-lh items-center text-2xl leading-tight font-semibold tracking-tight whitespace-nowrap tabular-nums max-md:group-first/stat:text-4xl lg:text-3xl">
        {children}
      </dd>
    </div>
  );
}

export { Stats, Stat };
