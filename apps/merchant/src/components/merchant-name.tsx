import { cn } from "@repo/ui/lib/utils";

import { useMerchant } from "#/hooks/use-merchant-access";

export function MerchantName({ className }: { className?: string }) {
  const merchant = useMerchant();

  return (
    <span className={cn("min-w-0 truncate font-semibold", className)}>
      {merchant.name}
    </span>
  );
}
