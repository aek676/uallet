import type { ReactNode } from "react";

import { TopBar } from "@repo/ui/components/top-bar";

import { MerchantName } from "#/components/merchant-name";

/**
 * A charge, in front of the student: only the merchant's name above it,
 * nothing to tap by mistake.
 */
export function ChargeLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <TopBar center={<MerchantName className="text-lg" />} />
      <main className="flex flex-1 flex-col p-4 sm:p-8">{children}</main>
    </>
  );
}
