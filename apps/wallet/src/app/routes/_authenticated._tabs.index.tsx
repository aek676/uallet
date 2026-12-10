import { createFileRoute, Link } from "@tanstack/react-router";
import { ScanLineIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";

import { BrandLink } from "#/components/brand-link";
import { UserAvatar } from "#/components/user-avatar";
import { BalanceCard } from "#/features/balance/components/balance-card";
import { NoPayments } from "#/features/pay/components/no-payments";
import { PaymentLinkDialog } from "#/features/pay/components/payment-link-dialog";
import { PaymentList } from "#/features/pay/components/payment-list";
import { usePaymentHistory } from "#/features/pay/hooks/use-payment-history";
import { toPaymentLink } from "#/features/pay/utils/payment-link";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import { m } from "#/paraglide/messages.js";

export const Route = createFileRoute("/_authenticated/_tabs/")({
  component: Home,
});

const RECENT = 3;

function Recent() {
  const payments = usePaymentHistory();

  return (
    <section aria-labelledby="recent-heading" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 id="recent-heading" className="text-lg font-semibold">
          {m.wallet_home_recent()}
        </h2>
        {payments.length > RECENT && (
          <Link
            to="/history"
            className="text-sm font-medium text-primary hover:underline"
          >
            {m.wallet_home_see_all()}
          </Link>
        )}
      </div>
      {payments.length === 0 ? (
        <NoPayments />
      ) : (
        <PaymentList payments={payments.slice(0, RECENT)} when="day" />
      )}
    </section>
  );
}

function Home() {
  const { address, user } = useConnectedAccount();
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
      <section className="flex flex-col gap-2.5">
        <Button size="xl" nativeButton={false} render={<Link to="/scan" />}>
          <ScanLineIcon />
          {m.wallet_pay_scan_qr()}
        </Button>
        <PaymentLinkDialog
          onLink={(link) =>
            void navigate({
              to: "/pay",
              search: { link: toPaymentLink(link) },
            })
          }
        />
      </section>
      <Recent />
    </>
  );
}
