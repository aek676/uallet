import { Link } from "@tanstack/react-router";
import { QrCodeIcon, SettingsIcon, StoreIcon } from "lucide-react";
import type { ReactNode } from "react";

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

/** The sections in a sidebar, with the merchant at the bottom: tablets and up. */
export function SideNav() {
  const merchant = useMerchant();

  return (
    <aside className="sticky top-16 hidden h-[calc(100svh-4rem)] w-64 shrink-0 flex-col justify-between border-r bg-card p-4 md:flex">
      <nav aria-label={m.merchant_nav_label()} className="flex flex-col gap-1">
        {SECTIONS.map(({ to, icon, label }) => (
          <Link
            key={to}
            to={to}
            activeOptions={{ exact: true }}
            className="flex h-12 items-center gap-3 rounded-xl px-4 font-medium text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[status=active]:bg-secondary data-[status=active]:text-primary [&_svg]:size-5"
          >
            {icon}
            {label()}
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-3 rounded-xl bg-muted p-3">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-primary"
        >
          <StoreIcon className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{merchant.name}</p>
          <p className="text-xs text-muted-foreground">
            {m.merchant_verified()}
          </p>
        </div>
      </div>
    </aside>
  );
}

/** The sections at the bottom of the screen: phones. */
export function BottomNav() {
  return (
    <nav
      aria-label={m.merchant_nav_label()}
      className="fixed inset-x-0 bottom-0 z-10 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <div className="mx-auto grid h-18 max-w-md grid-cols-2 items-center gap-2 px-4">
        {SECTIONS.map(({ to, icon, label }) => (
          <Link
            key={to}
            to={to}
            activeOptions={{ exact: true }}
            className="flex flex-col items-center gap-1 rounded-2xl px-3 py-2 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[status=active]:bg-secondary data-[status=active]:text-primary [&_svg]:size-6"
          >
            {icon}
            {label()}
          </Link>
        ))}
      </div>
    </nav>
  );
}
