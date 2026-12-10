import { formatDay } from "#/lib/format";
import type { HistoryPayment } from "#/stores/sent-payments";

export type Day = { label: string; payments: HistoryPayment[] };

/** Consecutive payments of the same day, in the order given. */
export function byDay(payments: readonly HistoryPayment[]): Day[] {
  const days: Day[] = [];
  for (const payment of payments) {
    const label = formatDay(payment.details.sentAt);
    const last = days.at(-1);
    if (last?.label === label) last.payments.push(payment);
    else days.push({ label, payments: [payment] });
  }
  return days;
}
