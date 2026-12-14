import { createFileRoute } from "@tanstack/react-router";

import { NoPayments } from "#/features/history/components/no-payments";
import { PaymentList } from "#/features/history/components/payment-list";
import { usePaymentHistory } from "#/features/history/hooks/use-payment-history";
import { byDay } from "#/features/history/utils/by-day";
import { m } from "#/paraglide/messages.js";

export const Route = createFileRoute("/_authenticated/_tabs/history")({
  component: History,
});

function History() {
  const payments = usePaymentHistory();

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">
          {m.wallet_nav_history()}
        </h1>
        <p className="text-sm text-muted-foreground">
          {m.wallet_history_description()}
        </p>
      </header>
      {payments.length === 0 ? (
        <NoPayments />
      ) : (
        byDay(payments).map((day) => (
          <section key={day.label} className="flex flex-col gap-2">
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground">
              {day.label}
            </h2>
            <PaymentList payments={day.payments} when="time" />
          </section>
        ))
      )}
    </>
  );
}
