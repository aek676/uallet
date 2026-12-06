import { INTL_LOCALES, LANGUAGE_NAMES } from "@repo/i18n/locales";

import { getLocale, locales } from "#/paraglide/runtime.js";

export function intlLocale(): string {
  return INTL_LOCALES[getLocale()];
}

export const LANGUAGES = locales.map((locale) => ({
  value: locale,
  label: LANGUAGE_NAMES[locale],
}));

export function localizeDocument() {
  document.documentElement.lang = getLocale();
}
