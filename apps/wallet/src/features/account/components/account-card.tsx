import type { Address } from "@solana/kit";
import { useQueryClient } from "@tanstack/react-query";
import { CopyIcon, LoaderCircleIcon, LogOutIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useEmbeddedWallet } from "@repo/embedded-wallet/react";
import type { WalletUser } from "@repo/embedded-wallet/types";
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

import { m } from "#/paraglide/messages.js";
import { shortenAddress } from "#/utils/shorten-address";

type AccountCardProps = {
  address: Address;
  user: WalletUser;
};

export function AccountCard({ address, user }: AccountCardProps) {
  const wallet = useEmbeddedWallet();
  const queryClient = useQueryClient();
  const [loggingOut, setLoggingOut] = useState(false);

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(address);
      toast.success(m.address_copied());
    } catch {
      toast.error(m.address_copy_failed());
    }
  }

  async function logout() {
    setLoggingOut(true);
    try {
      // The spinner stays until the page reloads or the login form replaces
      // this card.
      await wallet.logout();
      // Nothing of this account stays for the next one.
      queryClient.clear();
    } catch (error) {
      if (import.meta.env.DEV) console.warn("Couldn't log out", error);
      toast.error(m.log_out_failed());
      setLoggingOut(false);
    }
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{m.wallet_account_title()}</CardTitle>
        <CardDescription>
          {user.email ?? user.name ?? m.wallet_account_signed_in()}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <span className="text-xs text-muted-foreground">
          {m.address_on({ network: SOLANA_NETWORK.name })}
        </span>
        <div className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
          <span className="font-mono text-sm" title={address}>
            {shortenAddress(address)}
          </span>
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
      <CardFooter>
        <Button
          variant="outline"
          className="w-full"
          disabled={loggingOut}
          onClick={() => void logout()}
        >
          {loggingOut ? (
            <LoaderCircleIcon className="animate-spin" />
          ) : (
            <LogOutIcon />
          )}
          {m.log_out()}
        </Button>
      </CardFooter>
    </Card>
  );
}
