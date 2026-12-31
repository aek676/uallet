import { Link } from "@tanstack/react-router";
import {
  ChevronRightIcon,
  LifeBuoyIcon,
  SmartphoneIcon,
  UserKeyIcon,
  WalletIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { IconCircle } from "@repo/ui/components/icon-circle";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@repo/ui/components/item";

import { BackButton, FlowScreen } from "#/components/flow-screen";
import { useFocusOnMount } from "#/hooks/use-focus-on-mount";
import { m } from "#/paraglide/messages.js";

function OptionIcon({ children }: { children: ReactNode }) {
  return (
    <ItemMedia>
      <IconCircle shape="square" size="sm">
        {children}
      </IconCircle>
    </ItemMedia>
  );
}

/** A way that isn't built yet: it says so instead of leading anywhere. */
function Unavailable({
  icon,
  title,
  text,
}: {
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <li>
      <Item variant="outline" className="bg-card">
        <OptionIcon>{icon}</OptionIcon>
        <ItemContent>
          <ItemTitle>{title}</ItemTitle>
          <ItemDescription className="line-clamp-none">{text}</ItemDescription>
        </ItemContent>
      </Item>
    </li>
  );
}

/** The ways into a wallet without its passkey at hand. */
export function NoPasskeyScreen({ onBack }: { onBack: () => void }) {
  useFocusOnMount();

  return (
    <FlowScreen leading={<BackButton onClick={onBack} />}>
      <header className="flex flex-col items-center gap-3 text-center">
        <IconCircle size="xl">
          <UserKeyIcon />
        </IconCircle>
        <h1 className="text-2xl font-semibold tracking-tight text-balance outline-none">
          {m.wallet_options_title()}
        </h1>
        <p className="text-pretty text-muted-foreground">
          {m.wallet_options_description()}
        </p>
      </header>
      <ItemGroup className="gap-3">
        <Unavailable
          icon={<SmartphoneIcon />}
          title={m.wallet_options_new_phone()}
          text={m.wallet_options_new_phone_text()}
        />
        <Unavailable
          icon={<LifeBuoyIcon />}
          title={m.wallet_options_lost_phone()}
          text={m.wallet_options_lost_phone_text()}
        />
        <li>
          <Item
            variant="outline"
            className="bg-card"
            render={<Link to="/sign-up" />}
          >
            <OptionIcon>
              <WalletIcon />
            </OptionIcon>
            <ItemContent>
              <ItemTitle>{m.wallet_options_sign_up()}</ItemTitle>
            </ItemContent>
            <ItemActions>
              <ChevronRightIcon aria-hidden className="size-5 text-primary" />
            </ItemActions>
          </Item>
        </li>
      </ItemGroup>
    </FlowScreen>
  );
}
