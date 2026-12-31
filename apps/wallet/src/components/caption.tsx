import type { ReactNode } from "react";

/** Under a button: what tapping it leads to. */
export function Caption({ children }: { children: ReactNode }) {
  return (
    <p className="pt-1 text-center text-xs text-muted-foreground">{children}</p>
  );
}
