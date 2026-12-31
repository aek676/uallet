import { fromBaseUnits } from "./amount";

/**
 * One `Intl` formatter per locale: building them is slow, and the apps only
 * use one or two locales.
 */
function perLocale<T>(create: (locale: string) => T): (locale: string) => T {
  const formatters = new Map<string, T>();
  return (locale) => {
    let formatter = formatters.get(locale);
    if (!formatter) {
      formatter = create(locale);
      formatters.set(locale, formatter);
    }
    return formatter;
  };
}

// Truncate, never round up: a balance must not look bigger than it is
// (1,999999 € shows 1,99 €, not 2,00 €).
const euros = perLocale(
  (locale) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "EUR",
      roundingMode: "trunc",
    }),
);

function isDecimal(value: string): value is Intl.StringNumericLiteral {
  return /^\d+(\.\d+)?$/.test(value);
}

// `Intl.NumberFormat` formats decimal strings exactly, without going through
// a float. `fromBaseUnits` always returns one.
function toDecimal(units: bigint, decimals: number): Intl.StringNumericLiteral {
  const decimal = fromBaseUnits(units, decimals);
  if (!isDecimal(decimal)) {
    throw new RangeError(`Not a decimal amount: "${decimal}"`);
  }
  return decimal;
}

/**
 * `1_200_000n` (6 decimals) -> `"€1.20"` in `en-US`, `"1,20 €"` in `es-ES`.
 * `locale` is a BCP 47 tag, as `Intl` takes it.
 */
export function formatEuros(
  units: bigint,
  decimals: number,
  locale: string,
): string {
  return euros(locale).format(toDecimal(units, decimals));
}

const milliseconds = perLocale(
  (locale) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
);

const seconds = perLocale(
  (locale) =>
    new Intl.NumberFormat(locale, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
);

/** `850` -> `"850 ms"`, `1234` -> `"1.23 s"` in `en-US`. */
export function formatDuration(ms: number, locale: string): string {
  const rounded = Math.round(ms);
  return rounded < 1000
    ? `${milliseconds(locale).format(rounded)} ms`
    : `${seconds(locale).format(rounded / 1000)} s`;
}

/** `580_000` ms -> `"9:40"`: what's left, counting up to the next second. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  return `${minutes}:${String(total % 60).padStart(2, "0")}`;
}

const dateTime = perLocale(
  (locale) =>
    new Intl.DateTimeFormat(locale, {
      dateStyle: "short",
      timeStyle: "medium",
    }),
);

/**
 * A `Date.now()` timestamp in local time: `"11/10/26, 9:05:07 AM"` in
 * `en-US`.
 */
export function formatDateTime(timestamp: number, locale: string): string {
  return dateTime(locale).format(timestamp);
}

const time = perLocale(
  (locale) =>
    new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }),
);

/** The time of day in local time: `"09:05 AM"` in `en-US`, `"09:05"` in `es-ES`. */
export function formatTime(timestamp: number, locale: string): string {
  return time(locale).format(timestamp);
}
