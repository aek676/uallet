import { Link } from "@tanstack/react-router";

import { NoPayments } from "#/features/history/components/no-payments";
import { PaymentList } from "#/features/history/components/payment-list";
import { usePaymentHistory } from "#/features/history/hooks/use-payment-history";
import { m } from "#/paraglide/messages.js";

const RECENT = 3;

/** The last few payments on the home screen, with a way to all of them. */
export function RecentPayments() {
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
