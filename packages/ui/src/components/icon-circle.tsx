import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type * as React from "react";

const iconCircleVariants = cva(
  "inline-flex shrink-0 items-center justify-center",
  {
    variants: {
      tone: {
        primary: "bg-secondary text-primary",
        success: "bg-success-muted text-success",
        warning: "bg-warning-muted text-warning",
        destructive: "bg-destructive-muted text-destructive",
        muted: "bg-muted text-muted-foreground",
        /** Done: a solid circle with a halo, for "Paid". */
        "success-solid":
          "bg-success text-primary-foreground ring-10 ring-success-muted",
      },
      shape: {
        circle: "rounded-full",
        /** A tile, for the icon of a row in a list. */
        square: "rounded-lg",
      },
      size: {
        sm: "size-10 [&_svg:not([class*='size-'])]:size-5",
        md: "size-12 [&_svg:not([class*='size-'])]:size-6",
        lg: "size-16 [&_svg:not([class*='size-'])]:size-8",
        xl: "size-20 [&_svg:not([class*='size-'])]:size-9",
      },
    },
    defaultVariants: {
      tone: "primary",
      shape: "circle",
      size: "md",
    },
  },
);

/**
 * An icon in a tinted circle: what a screen, a row or a result is about.
 * Decorative (`aria-hidden`): the text next to it says the same.
 */
function IconCircle({
  className,
  tone = "primary",
  shape = "circle",
  size = "md",
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof iconCircleVariants>) {
  return (
    <span
      data-slot="icon-circle"
      aria-hidden
      className={cn(iconCircleVariants({ tone, shape, size }), className)}
      {...props}
    />
  );
}

export { IconCircle, iconCircleVariants };
