import { Spinner } from "@repo/ui/components/spinner";

import { m } from "#/paraglide/messages.js";

/** The whole screen while something loads. */
export function LoadingScreen({ label = m.loading() }: { label?: string }) {
  return (
    <output className="flex min-h-svh flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
      <Spinner aria-hidden className="size-7 text-primary" />
      {label}
    </output>
  );
}
