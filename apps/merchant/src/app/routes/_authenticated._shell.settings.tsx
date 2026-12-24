import { createFileRoute } from "@tanstack/react-router";
import { GlobeIcon } from "lucide-react";

import { useEmbeddedWallet } from "@repo/embedded-wallet/react";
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
import { SettingsSection } from "@repo/ui/components/settings-section";

import { LanguagePicker } from "#/components/language-picker";
import { MerchantName } from "#/components/merchant-name";
import { PageTitle } from "#/components/page-title";
import { LogoutButton } from "#/features/auth/components/logout-button";
import { MetricsCard } from "#/features/metrics/components/metrics-card";
import { useMerchant } from "#/hooks/use-merchant-access";
import { m } from "#/paraglide/messages.js";

export const Route = createFileRoute("/_authenticated/_shell/settings")({
  component: Settings,
});

function Settings() {
  const merchant = useMerchant();
  const { session } = useEmbeddedWallet();
  const email = session.status === "logged-in" ? session.user.email : undefined;

  return (
    <>
      <PageTitle>{m.merchant_settings()}</PageTitle>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-6">
          <SettingsSection title={m.merchant_settings_shop()}>
            <Item>
              <ItemContent>
                <ItemTitle className="text-base">
                  <MerchantName />
                </ItemTitle>
                <ItemDescription>{m.merchant_registered_by()}</ItemDescription>
              </ItemContent>
            </Item>
            <Item>
              <ItemContent className="min-w-0">
                <ItemDescription>
                  {m.address_on({ network: SOLANA_NETWORK.name })}
                </ItemDescription>
                <ItemTitle className="font-mono text-sm break-all">
                  {merchant.address}
                </ItemTitle>
              </ItemContent>
              <ItemActions>
                <CopyButton
                  variant="outline"
                  value={merchant.address}
                  label={m.copy_address()}
                  copied={m.address_copied()}
                  failed={m.address_copy_failed()}
                >
                  {m.merchant_copy()}
                </CopyButton>
              </ItemActions>
            </Item>
          </SettingsSection>
          <SettingsSection title={m.merchant_settings_general()}>
            <Item>
              <ItemMedia variant="icon" aria-hidden>
                <GlobeIcon />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{m.language_menu_label()}</ItemTitle>
              </ItemContent>
              <ItemActions>
                <LanguagePicker variant="toggle" />
              </ItemActions>
            </Item>
          </SettingsSection>
        </div>
        <div className="flex flex-col gap-6">
          <SettingsSection title={m.merchant_settings_account()}>
            {email && (
              <Item>
                <ItemContent className="min-w-0">
                  <ItemDescription>
                    {m.merchant_settings_signed_in_as()}
                  </ItemDescription>
                  <ItemTitle className="break-all">{email}</ItemTitle>
                </ItemContent>
              </Item>
            )}
            <div className="p-2">
              <LogoutButton destructive className="w-full" />
            </div>
          </SettingsSection>
          {import.meta.env.DEV && (
            <SettingsSection
              title={m.merchant_settings_diagnostics()}
              card={false}
            >
              <MetricsCard />
            </SettingsSection>
          )}
        </div>
      </div>
    </>
  );
}
