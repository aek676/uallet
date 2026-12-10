import type { ReactNode } from "react";

import { MerchantName } from "#/components/merchant-name";

/**
 * A charge, in front of the student: only the merchant's name above it,
 * nothing to tap by mistake.
 */
export function ChargeLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="flex h-16 items-center justify-center border-b bg-card px-4">
        <MerchantName className="text-lg" />
      </header>
      <main className="flex flex-1 flex-col p-4 sm:p-8">{children}</main>
    </>
  );
}
