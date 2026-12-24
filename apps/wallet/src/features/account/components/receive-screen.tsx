import { ExternalLinkIcon, InfoIcon } from "lucide-react";

import { PAYMENT_TOKEN, SOLANA_NETWORK } from "@repo/payments/config";
import { getExplorerAddressUrl } from "@repo/payments/explorer";
import { Alert, AlertDescription } from "@repo/ui/components/alert";
import { Badge } from "@repo/ui/components/badge";
import { buttonVariants } from "@repo/ui/components/button";
import { Card, CardContent } from "@repo/ui/components/card";
import { CopyButton } from "@repo/ui/components/copy-button";
import { QrCode } from "@repo/ui/components/qr-code";

import { BackLink, FlowScreen } from "#/components/flow-screen";
import { UserAvatar } from "#/components/user-avatar";
import { WalletAddressItem } from "#/features/account/components/wallet-address-item";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import { m } from "#/paraglide/messages.js";

/** The wallet's address as a QR code, to be sent money from another wallet. */
export function ReceiveScreen() {
  const { address, user } = useConnectedAccount();
  const name = user.name ?? user.email;

  return (
    <FlowScreen
      title={m.wallet_receive_title()}
      leading={<BackLink to="/" />}
      actions={
        <>
          <CopyButton
            variant="default"
            size="xl"
            value={address}
            label={m.copy_address()}
            copied={m.address_copied()}
            failed={m.address_copy_failed()}
          >
            {m.copy_address()}
          </CopyButton>
          <a
            href={getExplorerAddressUrl(address)}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ variant: "link" })}
          >
            {m.view_in_explorer()}
            <ExternalLinkIcon />
          </a>
        </>
      }
    >
      <section className="flex flex-col items-center gap-1 text-center">
        <h2 className="text-xl font-semibold tracking-tight">
          {m.wallet_receive_heading()}
        </h2>
        <p className="text-sm text-pretty text-muted-foreground">
          {m.wallet_receive_description()}
        </p>
      </section>
      <Card>
        <CardContent className="flex flex-col items-center gap-3">
          {/* The bare address: what other wallets expect to scan. */}
          <QrCode
            value={address}
            title={m.wallet_receive_qr_title()}
            className="w-56"
          />
          {name && (
            <div className="flex max-w-full items-center gap-2">
              <UserAvatar className="size-8 text-xs" />
              <p className="min-w-0 font-medium wrap-anywhere">{name}</p>
            </div>
          )}
          <Badge variant="secondary">{SOLANA_NETWORK.name}</Badge>
        </CardContent>
      </Card>
      <Card className="py-0">
        <WalletAddressItem address={address} />
      </Card>
      <Alert variant="info" role={undefined}>
        <InfoIcon aria-hidden />
        <AlertDescription>
          {m.wallet_receive_only_token({
            token: PAYMENT_TOKEN.symbol,
            network: SOLANA_NETWORK.name,
          })}
        </AlertDescription>
      </Alert>
    </FlowScreen>
  );
}
