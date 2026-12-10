import type { ReactNode } from "react";

import { MerchantName } from "#/components/merchant-name";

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
