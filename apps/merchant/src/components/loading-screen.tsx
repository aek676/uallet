import { Spinner } from "@repo/ui/components/spinner";

import { m } from "#/paraglide/messages.js";

/** In the middle of whatever is around it while something loads. */
export function LoadingScreen({ label = m.loading() }: { label?: string }) {
  return (
    <output className="m-auto flex flex-col items-center gap-3 text-sm text-muted-foreground">
      <Spinner aria-hidden className="size-7 text-primary" />
      {label}
    </output>
  );
}
