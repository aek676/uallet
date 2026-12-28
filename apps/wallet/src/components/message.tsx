import type { ReactNode } from "react";

/** Something went wrong (announced at once) or just didn't happen. */
export function Message({
  isError,
  children,
}: {
  isError: boolean;
  children: ReactNode;
}) {
  return isError ? (
    <p role="alert" className="text-center text-sm text-destructive">
      {children}
    </p>
  ) : (
    <output className="block text-center text-sm text-muted-foreground">
      {children}
    </output>
  );
}
