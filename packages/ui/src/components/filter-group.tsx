import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

import { ToggleGroup, ToggleGroupItem } from "#components/toggle-group";

const filterGroupVariants = cva("", {
  variants: {
    variant: {
      /**
       * Options on a muted track: equal parts across a phone, as wide as its
       * content from `md`.
       */
      segmented: "w-full rounded-xl bg-muted p-1 md:w-fit",
      /**
       * Separate outlined options: on a phone, pills in one row that scrolls
       * sideways; from `md`, rounded rectangles that wrap if they must.
       */
      chips:
        "w-auto min-w-0 scrollbar-none overflow-x-auto py-1 md:w-fit md:flex-wrap md:overflow-visible md:py-0",
    },
  },
});

const filterGroupItemVariants = cva(
  "text-muted-foreground aria-pressed:hover:text-primary-foreground",
  {
    variants: {
      variant: {
        segmented:
          "h-11 flex-1 px-2 aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm aria-pressed:hover:bg-card aria-pressed:hover:text-foreground md:flex-none md:px-5 md:aria-pressed:bg-primary md:aria-pressed:text-primary-foreground md:aria-pressed:hover:bg-primary md:aria-pressed:hover:text-primary-foreground",
        chips:
          "h-9 rounded-full border border-border bg-card px-4 aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary md:h-11 md:rounded-lg md:px-3 lg:px-4",
      },
    },
  },
);

type FilterGroupProps<T extends string> = Required<
  VariantProps<typeof filterGroupVariants>
> & {
  options: readonly { value: T; label: string }[];
  value: T;
  onValueChange: (value: T) => void;
  /** Accessible name of the group, already translated by the app. */
  label: string;
  className?: string;
};

/**
 * Scrolls a row wider than the phone until its pressed option shows. By hand,
 * as `scrollIntoView` may move the page too.
 */
function showPressed(group: HTMLElement | null) {
  const pressed = group?.querySelector("[aria-pressed=true]");
  if (!group || !pressed) return;
  const row = group.getBoundingClientRect();
  const option = pressed.getBoundingClientRect();
  group.scrollLeft +=
    option.left + option.width / 2 - (row.left + row.width / 2);
}

/** A filter: options side by side, exactly one always pressed. */
function FilterGroup<T extends string>({
  variant,
  options,
  value,
  onValueChange,
  label,
  className,
}: FilterGroupProps<T>) {
  return (
    <ToggleGroup
      ref={showPressed}
      aria-label={label}
      value={[value]}
      onValueChange={([next]) => {
        // Pressing the current option again would leave none selected.
        const option = options.find((candidate) => candidate.value === next);
        if (option) onValueChange(option.value);
      }}
      spacing={variant === "segmented" ? 1 : 1.5}
      className={cn(filterGroupVariants({ variant }), className)}
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value}
          className={filterGroupItemVariants({ variant })}
        >
          {option.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export { FilterGroup };
