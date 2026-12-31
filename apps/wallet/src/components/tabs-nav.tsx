import { Link } from "@tanstack/react-router";
import {
  HistoryIcon,
  HouseIcon,
  ScanLineIcon,
  UserRoundIcon,
} from "lucide-react";

import { BottomNav, BottomNavItem } from "@repo/ui/components/bottom-nav";

import { useConnectedAccount } from "#/hooks/use-connected-account";
import { m } from "#/paraglide/messages.js";

/**
 * The tabs' navigation, at the bottom of the screen. "Pay" opens the scanner:
 * it's a step, not a tab, so it never shows as the current one. An account
 * that can't pay has no "Pay".
 */
export function TabsNav() {
  const { payer } = useConnectedAccount();

  return (
    <BottomNav aria-label={m.wallet_nav_label()}>
      <BottomNavItem render={<Link to="/" activeOptions={{ exact: true }} />}>
        <HouseIcon />
        {m.wallet_nav_home()}
      </BottomNavItem>
      {payer && (
        <BottomNavItem className="group" render={<Link to="/scan" />}>
          <span className="-mt-8 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-transform group-hover:scale-105">
            <ScanLineIcon className="size-7" />
          </span>
          {m.wallet_nav_pay()}
        </BottomNavItem>
      )}
      <BottomNavItem render={<Link to="/history" />}>
        <HistoryIcon />
        {m.wallet_nav_history()}
      </BottomNavItem>
      <BottomNavItem render={<Link to="/profile" />}>
        <UserRoundIcon />
        {m.wallet_nav_profile()}
      </BottomNavItem>
    </BottomNav>
  );
}
