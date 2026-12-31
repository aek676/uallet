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

// Built once: changing the language reloads the page.
const dayTime = new Intl.DateTimeFormat(intlLocale(), {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** `"Dec 24, 01:19 AM"`: the day and the time, without the year or seconds. */
export function formatDayTime(timestamp: number): string {
  return dayTime.format(timestamp);
}

const percent = new Intl.NumberFormat(intlLocale(), {
  style: "percent",
  maximumFractionDigits: 0,
});

export function formatPercent(value: number): string {
  return percent.format(value);
}

const euroParts = new Intl.NumberFormat(intlLocale(), {
  style: "currency",
  currency: "EUR",
}).formatToParts(1.5);

/** The language's decimal separator, as the amount keypad types it. */
export const DECIMAL_SEPARATOR =
  euroParts.find((part) => part.type === "decimal")?.value ?? ".";

/** Whether the language writes € after the amount ("1,50 €") or before. */
export const EURO_AFTER =
  euroParts.findIndex((part) => part.type === "currency") >
  euroParts.findIndex((part) => part.type === "integer");
