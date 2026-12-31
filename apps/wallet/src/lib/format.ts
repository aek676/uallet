import {
  formatDateTime as formatDateTimeIn,
  formatDuration as formatDurationIn,
  formatEuros as formatEurosIn,
  formatTime as formatTimeIn,
} from "@repo/payments/format";

import { intlLocale } from "#/lib/i18n";

export { formatCountdown } from "@repo/payments/format";

export function formatEuros(units: bigint, decimals: number): string {
  return formatEurosIn(units, decimals, intlLocale());
}

export function formatDuration(ms: number): string {
  return formatDurationIn(ms, intlLocale());
}

export function formatDateTime(timestamp: number): string {
  return formatDateTimeIn(timestamp, intlLocale());
}

/** `"10:42"`: the time of day, in the locale's clock. */
export function formatTime(timestamp: number): string {
  return formatTimeIn(timestamp, intlLocale());
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

const sentenceCase = (text: string) =>
  text.charAt(0).toLocaleUpperCase() + text.slice(1);

const relative = new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" });
const dayThisYear = new Intl.DateTimeFormat(intlLocale(), {
  day: "numeric",
  month: "short",
});
const dayOtherYear = new Intl.DateTimeFormat(intlLocale(), {
  day: "numeric",
  month: "short",
  year: "numeric",
});

/**
 * The day something happened, as people say it: "Today", "Yesterday",
 * "1 Dec", or "1 Dec 2025" for another year.
 */
export function formatDay(timestamp: number, now = Date.now()): string {
  const date = new Date(timestamp);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);

  if (sameDay(date, today)) return sentenceCase(relative.format(0, "day"));
  if (sameDay(date, yesterday)) return sentenceCase(relative.format(-1, "day"));

  const day =
    date.getFullYear() === today.getFullYear() ? dayThisYear : dayOtherYear;
  return day.format(date);
}

const dateAndTime = new Intl.DateTimeFormat(intlLocale(), {
  dateStyle: "medium",
  timeStyle: "short",
});

/** `"8 Dec 2026, 10:42"`: a full date and time, for a payment's detail. */
export function formatDateAndTime(timestamp: number): string {
  return dateAndTime.format(timestamp);
}
