import { Link } from "@tanstack/react-router";
import {
  HistoryIcon,
  HouseIcon,
  ScanLineIcon,
  UserRoundIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { m } from "#/paraglide/messages.js";

function Tab({
  to,
  icon,
  label,
}: {
  to: "/" | "/history" | "/profile";
  icon: ReactNode;
  label: string;
}) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: to === "/" }}
      className="flex flex-col items-center gap-1 rounded-2xl px-3 py-2 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-[status=active]:bg-secondary data-[status=active]:text-secondary-foreground [&_svg]:size-6"
    >
      {icon}
      {label}
    </Link>
  );
}

/**
 * The tabs' navigation, at the bottom of the screen. "Pay" opens the scanner:
 * it's a step, not a tab, so it never shows as the current one.
 */
export function BottomNav() {
  return (
    <nav
      aria-label={m.wallet_nav_label()}
      className="fixed inset-x-0 bottom-0 z-10 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
    >
      <div className="mx-auto grid h-20 max-w-md grid-cols-4 items-center px-3">
        <Tab to="/" icon={<HouseIcon />} label={m.wallet_nav_home()} />
        <Link
          to="/scan"
          className="group flex flex-col items-center gap-1 text-xs font-medium text-muted-foreground outline-none"
        >
          <span className="-mt-8 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-transform group-hover:scale-105 group-focus-visible:ring-3 group-focus-visible:ring-ring/50">
            <ScanLineIcon className="size-7" />
          </span>
          {m.wallet_nav_pay()}
        </Link>
        <Tab
          to="/history"
          icon={<HistoryIcon />}
          label={m.wallet_nav_history()}
        />
        <Tab
          to="/profile"
          icon={<UserRoundIcon />}
          label={m.wallet_nav_profile()}
        />
      </div>
    </nav>
  );
}
