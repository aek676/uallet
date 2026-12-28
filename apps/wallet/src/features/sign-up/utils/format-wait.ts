import { intlLocale } from "#/lib/i18n";

/** `"45 seconds"`, `"12 minutes"`: rounded up, to wait long enough. */
export function formatWait(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  const [value, unit] =
    seconds < 60 ? [seconds, "second"] : [Math.ceil(seconds / 60), "minute"];
  return new Intl.NumberFormat(intlLocale(), {
    style: "unit",
    unit,
    unitDisplay: "long",
  }).format(value);
}
