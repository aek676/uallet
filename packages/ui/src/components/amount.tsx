import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const amountVariants = cva(
  "leading-none font-semibold tracking-tight tabular-nums",
  {
    variants: {
      size: {
        lg: "text-5xl",
        xl: "text-6xl",
        "2xl": "text-6xl sm:text-7xl",
      },
      tone: {
        /** The surrounding color: on a card, or on a primary background. */
        default: "",
        muted: "text-muted-foreground",
      },
    },
    defaultVariants: {
      size: "xl",
      tone: "default",
    },
  },
);

/**
 * A large amount of money, already formatted by the app ("€3.50"): the
 * figure a screen is about. A `p` unless `render` says otherwise.
 */
function Amount({
  className,
  size = "xl",
  tone = "default",
  render,
  ...props
}: useRender.ComponentProps<"p"> & VariantProps<typeof amountVariants>) {
  return useRender({
    defaultTagName: "p",
    props: mergeProps<"p">(
      { className: cn(amountVariants({ size, tone }), className) },
      props,
    ),
    render,
    state: { slot: "amount", size, tone },
  });
}

export { Amount, amountVariants };
