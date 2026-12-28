import { createFileRoute, Link } from "@tanstack/react-router";
import { ScanLineIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";

import { BrandLink } from "#/components/brand-link";
import { UserAvatar } from "#/components/user-avatar";
import { BalanceCard } from "#/features/balance/components/balance-card";
import { RecentPayments } from "#/features/history/components/recent-payments";
import { PaymentLinkDialog } from "#/features/pay/components/payment-link-dialog";
import { toPaymentLink } from "#/features/pay/utils/payment-link";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import { m } from "#/paraglide/messages.js";

export const Route = createFileRoute("/_authenticated/_tabs/")({
  component: Home,
});

function Home() {
  const { address, user, payer } = useConnectedAccount();
  const navigate = Route.useNavigate();
  const firstName = user.name?.split(" ")[0];

  return (
    <>
      <header className="flex items-center justify-between">
        <BrandLink />
        <Link
          to="/profile"
          aria-label={m.wallet_nav_profile()}
          className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <UserAvatar />
        </Link>
      </header>
      <section className="flex flex-col gap-0.5">
        <h1 className="text-2xl font-semibold tracking-tight">
          {firstName
            ? m.wallet_home_greeting_name({ name: firstName })
            : m.wallet_home_greeting()}
        </h1>
        {user.email && (
          <p className="truncate text-sm text-muted-foreground">{user.email}</p>
        )}
      </section>
      <BalanceCard owner={address} />
      {payer && (
        <section className="flex flex-col gap-2.5">
          <Button size="xl" nativeButton={false} render={<Link to="/scan" />}>
            <ScanLineIcon />
            {m.wallet_pay_scan_qr()}
          </Button>
          {import.meta.env.DEV && (
            <PaymentLinkDialog
              onLink={(link) =>
                void navigate({
                  to: "/pay",
                  search: { link: toPaymentLink(link) },
                })
              }
            />
          )}
        </section>
      )}
      <RecentPayments />
    </>
  );
}
