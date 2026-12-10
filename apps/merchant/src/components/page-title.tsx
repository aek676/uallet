import type { ReactNode } from "react";

import { MerchantName } from "#/components/merchant-name";

/**
 * The screen's heading. On phones, which have no header, the merchant's name
 * goes beside it.
 */
export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">
        {children}
      </h1>
      <MerchantName className="text-sm md:hidden" />
    </div>
  );
}
