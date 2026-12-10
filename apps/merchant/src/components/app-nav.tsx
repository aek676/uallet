import { Link, useMatchRoute } from "@tanstack/react-router";
import { QrCodeIcon, SettingsIcon, StoreIcon } from "lucide-react";
import type { ReactNode } from "react";

import { BottomNav, BottomNavItem } from "@repo/ui/components/bottom-nav";
import { IconCircle } from "@repo/ui/components/icon-circle";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@repo/ui/components/sidebar";

import { useMerchant } from "#/hooks/use-merchant-access";
import { m } from "#/paraglide/messages.js";

/** The app's sections: only screens that exist. */
const SECTIONS: readonly {
  to: "/" | "/settings";
  icon: ReactNode;
  label: () => string;
}[] = [
  { to: "/", icon: <QrCodeIcon />, label: m.merchant_new_charge },
  { to: "/settings", icon: <SettingsIcon />, label: m.merchant_settings },
];

/**
 * The sections in a sidebar, with the merchant at the bottom: tablets and
 * up. Inside a `SidebarProvider`, under the header.
 */
export function SideNav() {
  const merchant = useMerchant();
  const matchRoute = useMatchRoute();

  return (
    <Sidebar
      collapsible="none"
      className="sticky top-16 hidden h-[calc(100svh-4rem)] border-r md:flex"
    >
      <SidebarContent>
        <SidebarGroup className="p-4">
          <SidebarGroupContent>
            <nav aria-label={m.merchant_nav_label()}>
              <SidebarMenu className="gap-1">
                {SECTIONS.map(({ to, icon, label }) => (
                  <SidebarMenuItem key={to}>
                    <SidebarMenuButton
                      size="lg"
                      isActive={Boolean(matchRoute({ to }))}
                      render={<Link to={to} activeOptions={{ exact: true }} />}
                      className="gap-3 rounded-xl px-4 text-base [&_svg]:size-5"
                    >
                      {icon}
                      <span>{label()}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </nav>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="p-4">
        <div className="flex items-center gap-3 rounded-xl bg-muted p-3">
          <IconCircle size="sm">
            <StoreIcon />
          </IconCircle>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{merchant.name}</p>
            <p className="text-xs text-muted-foreground">
              {m.merchant_verified()}
            </p>
          </div>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

/** The sections at the bottom of the screen: phones. */
export function PhoneNav() {
  return (
    <BottomNav aria-label={m.merchant_nav_label()} className="md:hidden">
      {SECTIONS.map(({ to, icon, label }) => (
        <BottomNavItem
          key={to}
          render={<Link to={to} activeOptions={{ exact: true }} />}
        >
          {icon}
          {label()}
        </BottomNavItem>
      ))}
    </BottomNav>
  );
}
