import type { Address } from "@solana/kit";
import { CopyIcon } from "lucide-react";
import { toast } from "sonner";

import { SOLANA_NETWORK } from "@repo/payments/config";
import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";

import { LogoutButton } from "#/features/auth/components/logout-button";
import { m } from "#/paraglide/messages.js";

type NotAMerchantProps = {
  /** The logged-in account, which has no attestation in the registry. */
  address: Address;
  /** Reads the registry again, e.g. once the address has been registered. */
  onCheckAgain: () => void;
};

/**
 * The account logged in, but the API refused a merchant session for it: its
 * address isn't in the merchant registry. Shows the address in full, to give
 * to whoever registers merchants. The header is an alert: it replaces the
 * loading screen without moving focus.
 */
export function NotAMerchant({ address, onCheckAgain }: NotAMerchantProps) {
  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      toast.success(m.address_copied());
    } catch {
      toast.error(m.address_copy_failed());
    }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader role="alert">
        <CardTitle>{m.merchant_not_registered_title()}</CardTitle>
        <CardDescription>
          {m.merchant_not_registered_description()}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <span className="text-xs text-muted-foreground">
          {m.address_on({ network: SOLANA_NETWORK.name })}
        </span>
        <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
          <span className="font-mono text-sm break-all">{address}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.copy_address()}
            onClick={() => void copyAddress()}
          >
            <CopyIcon />
          </Button>
        </div>
      </CardContent>
      <CardFooter className="flex flex-col gap-2">
        <Button className="w-full" onClick={onCheckAgain}>
          {m.merchant_check_again()}
        </Button>
        <LogoutButton />
      </CardFooter>
    </Card>
  );
}
