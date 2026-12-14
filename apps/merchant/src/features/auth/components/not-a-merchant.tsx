import type { Address } from "@solana/kit";
import { LockIcon, StoreIcon } from "lucide-react";

import { SOLANA_NETWORK } from "@repo/payments/config";
import { Button } from "@repo/ui/components/button";
import { CopyButton } from "@repo/ui/components/copy-button";

import { StatusCard } from "#/components/status-card";
import { LogoutButton } from "#/features/auth/components/logout-button";
import { m } from "#/paraglide/messages.js";

type NotAMerchantProps = {
  address: Address;
  onCheckAgain: () => void;
};

export function NotAMerchant({ address, onCheckAgain }: NotAMerchantProps) {
  return (
    <StatusCard
      tone="muted"
      icon={StoreIcon}
      badge={LockIcon}
      title={m.merchant_not_registered_title()}
      description={m.merchant_not_registered_description()}
      alert
      actions={
        <>
          <Button size="xl" onClick={onCheckAgain}>
            {m.merchant_check_again()}
          </Button>
          <LogoutButton />
        </>
      }
    >
      <div className="flex w-full flex-col gap-2 text-left">
        <span className="text-xs font-medium text-muted-foreground">
          {m.address_on({ network: SOLANA_NETWORK.name })}
        </span>
        <div className="flex items-center gap-3 rounded-xl border bg-muted/50 p-3 pl-4">
          <span className="min-w-0 flex-1 font-mono text-sm break-all">
            {address}
          </span>
          <CopyButton
            variant="outline"
            value={address}
            label={m.copy_address()}
            copied={m.address_copied()}
            failed={m.address_copy_failed()}
          >
            {m.merchant_copy()}
          </CopyButton>
        </div>
      </div>
    </StatusCard>
  );
}
