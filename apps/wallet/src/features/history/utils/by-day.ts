import { formatDay } from "#/lib/format";
import { m } from "#/paraglide/messages.js";
import type { SentPayment } from "#/stores/sent-payments";

export type Day = { label: string; payments: SentPayment[] };

/** Consecutive payments of the same day, newest first; undated ones last. */
export function byDay(payments: readonly SentPayment[]): Day[] {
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
