import { cn } from "cn";
import { Loader2Icon } from "lucide-react";

/** Decorative: say what is loading in text next to it. */
function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <Loader2Icon
      data-slot="spinner"
      aria-hidden
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  );
}

export { Spinner };
