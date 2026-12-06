import { INTL_LOCALES, LANGUAGE_NAMES } from "@repo/i18n/locales";

import { m } from "#/paraglide/messages.js";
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
  document.title = m.merchant_document_title();
}
