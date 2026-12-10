import { createFileRoute } from "@tanstack/react-router";

import { NoPayments } from "#/features/pay/components/no-payments";
import { PaymentList } from "#/features/pay/components/payment-list";
import { usePaymentHistory } from "#/features/pay/hooks/use-payment-history";
import type { SentPayment } from "#/features/pay/stores/sent-payments";
import { formatDay } from "#/lib/format";
import { m } from "#/paraglide/messages.js";

export const Route = createFileRoute("/_authenticated/_tabs/history")({
  component: History,
});

type Day = { label: string; payments: SentPayment[] };

/** Consecutive payments of the same day, newest first; undated ones last. */
function byDay(payments: readonly SentPayment[]): Day[] {
  const days: Day[] = [];
  const undated: SentPayment[] = [];
  for (const payment of payments) {
    if (!payment.details) {
      undated.push(payment);
      continue;
    }
    const label = formatDay(payment.details.sentAt);
    const last = days.at(-1);
    if (last?.label === label) last.payments.push(payment);
    else days.push({ label, payments: [payment] });
  }
  if (undated.length > 0) {
    days.push({ label: m.wallet_history_undated(), payments: undated });
  }
  return days;
}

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
