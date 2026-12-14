import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

const topBarVariants = cva(
  "grid h-16 shrink-0 grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-3",
  {
    variants: {
      variant: {
        /** A header across the screen, on the card color. */
        bar: "border-b bg-card px-4 sm:px-6",
        /** Inside a screen's own padding: no background or border. */
        plain: "",
      },
    },
    defaultVariants: {
      variant: "bar",
    },
  },
);

type TopBarProps = Omit<React.ComponentProps<"header">, "children"> &
  VariantProps<typeof topBarVariants> & {
    start?: React.ReactNode;
    /** Centered on the screen, whatever the sides hold. */
    center?: React.ReactNode;
    end?: React.ReactNode;
  };

/** A screen's top bar: something at the start, the middle and the end. */
function TopBar({
  className,
  variant = "bar",
  start,
  center,
  end,
  ...props
}: TopBarProps) {
  return (
    <header
      data-slot="top-bar"
      className={cn(topBarVariants({ variant }), className)}
      {...props}
    >
      <div className="flex min-w-0 items-center justify-self-start">
        {start}
      </div>
      <div className="flex min-w-0 items-center justify-center">{center}</div>
      <div className="flex min-w-0 items-center gap-1 justify-self-end">
        {end}
      </div>
    </header>
  );
}

export { TopBar, topBarVariants };
