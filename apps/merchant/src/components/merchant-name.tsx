import { VerifiedIcon } from "@repo/ui/components/verified-icon";
import { cn } from "@repo/ui/lib/utils";

import { useMerchant } from "#/hooks/use-merchant-access";
import { m } from "#/paraglide/messages.js";

/** The logged-in merchant's attested name, with the verified badge. */
export function MerchantName({ className }: { className?: string }) {
  const merchant = useMerchant();

  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5 font-semibold",
        className,
      )}
    >
      <span className="truncate">{merchant.name}</span>
      <VerifiedIcon label={m.merchant_verified()} className="shrink-0" />
    </span>
  );
}
