import { createFileRoute, Link } from "@tanstack/react-router";
import { GlobeIcon, QrCodeIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemMedia,
  ItemTitle,
} from "@repo/ui/components/item";
import { LanguageToggle } from "@repo/ui/components/language-toggle";
import { SettingsSection } from "@repo/ui/components/settings-section";

import { BrandLink } from "#/components/brand-link";
import { UserAvatar } from "#/components/user-avatar";
import { LogoutButton } from "#/features/account/components/logout-button";
import { WalletAddressItem } from "#/features/account/components/wallet-address-item";
import { MetricsCard } from "#/features/metrics/components/metrics-card";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import { LANGUAGES } from "#/lib/i18n";
import { m } from "#/paraglide/messages.js";
import { getLocale, setLocale } from "#/paraglide/runtime.js";

export const Route = createFileRoute("/_authenticated/_tabs/profile")({
  component: Profile,
});

function Profile() {
  const { address, user } = useConnectedAccount();

  return (
    <>
      <header>
        <BrandLink />
      </header>
      <section className="flex flex-col items-center pt-2 text-center">
        <UserAvatar className="mb-3 size-20 text-2xl" />
        <h1 className="text-2xl font-semibold tracking-tight wrap-anywhere">
          {user.name ?? user.email ?? m.wallet_nav_profile()}
        </h1>
        {user.name && user.email && (
          <p className="mt-0.5 text-sm wrap-anywhere text-muted-foreground">
            {user.email}
          </p>
        )}
      </section>
      <SettingsSection title={m.wallet_profile_account()}>
        <WalletAddressItem
          address={address}
          action={
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-primary"
              aria-label={m.wallet_receive_title()}
              nativeButton={false}
              render={<Link to="/receive" />}
            >
              <QrCodeIcon />
            </Button>
          }
        />
      </SettingsSection>
      <SettingsSection title={m.wallet_profile_preferences()}>
        <Item className="gap-3.5 rounded-none px-4 py-3">
          <ItemMedia variant="icon" className="text-muted-foreground">
            <GlobeIcon className="size-5.5" />
          </ItemMedia>
          <ItemContent>
            <ItemTitle className="text-[0.9375rem]">
              {m.language_menu_label()}
            </ItemTitle>
          </ItemContent>
          <ItemActions>
            <LanguageToggle
              languages={LANGUAGES}
              value={getLocale()}
              onValueChange={(locale) => void setLocale(locale)}
              label={m.language_menu_label()}
            />
          </ItemActions>
        </Item>
      </SettingsSection>
      <SettingsSection title={m.wallet_profile_diagnostics()} card={false}>
        <MetricsCard />
      </SettingsSection>
      <LogoutButton />
    </>
  );
}
