import type { Address } from "@solana/kit";
import { WalletIcon } from "lucide-react";
import type { ReactNode } from "react";

import { SOLANA_NETWORK } from "@repo/payments/config";
import { CopyButton } from "@repo/ui/components/copy-button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@repo/ui/components/item";

import { m } from "#/paraglide/messages.js";
import { shortenAddress } from "#/utils/shorten-address";

/** The wallet's address, to receive money or look it up in an explorer. */
export function WalletAddressItem({
  address,
  action,
}: {
  address: Address;
  /** An extra button, next to the copy one. */
  action?: ReactNode;
}) {
  return (
    <Item className="gap-3.5 rounded-none px-4 py-3">
      <ItemMedia variant="icon" className="text-muted-foreground">
        <WalletIcon className="size-5.5" />
      </ItemMedia>
      <ItemContent className="gap-0.5">
        <ItemTitle className="text-[0.9375rem]">
          {m.address_on({ network: SOLANA_NETWORK.name })}
        </ItemTitle>
        <ItemDescription className="font-mono" title={address}>
          {shortenAddress(address, 6)}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        {action}
        <CopyButton
          className="text-primary"
          value={address}
          label={m.copy_address()}
          copied={m.address_copied()}
          failed={m.address_copy_failed()}
        />
      </ItemActions>
    </Item>
  );
}
