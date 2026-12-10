import type { ComponentProps } from "react";

import { amountVariants } from "@repo/ui/components/amount";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@repo/ui/components/input-group";
import { cn } from "@repo/ui/lib/utils";

import { EURO_AFTER } from "#/lib/format";

type AmountInputProps = Omit<
  ComponentProps<typeof InputGroupInput>,
  "value" | "size"
> & {
  value: string;
};

/**
 * The charge's amount typed as the screen's big figure (`Amount`'s type),
 * with the € where the language writes it. It grows with what's typed
 * (`field-sizing`, with `size` for browsers without it).
 */
export function AmountInput({ value, ...props }: AmountInputProps) {
  return (
    <InputGroup className="size-auto max-w-full items-baseline gap-1 border-transparent bg-transparent px-1">
      <InputGroupInput
        inputMode="decimal"
        autoComplete="off"
        size={Math.max(value.length, 4)}
        value={value}
        className={cn(
          amountVariants({ size: "xl" }),
          "field-sizing-content size-auto flex-none px-0 py-1",
        )}
        {...props}
      />
      <InputGroupAddon align={EURO_AFTER ? "inline-end" : "inline-start"}>
        <InputGroupText aria-hidden className="text-3xl font-medium">
          €
        </InputGroupText>
      </InputGroupAddon>
    </InputGroup>
  );
}
