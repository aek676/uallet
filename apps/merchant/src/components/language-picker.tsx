import { LanguageMenu } from "@repo/ui/components/language-menu";
import { LanguageToggle } from "@repo/ui/components/language-toggle";

import { LANGUAGES } from "#/lib/i18n";
import { m } from "#/paraglide/messages.js";
import { getLocale, setLocale } from "#/paraglide/runtime.js";

type LanguagePickerProps = {
  /** `menu` for a header, `toggle` (every language in sight) elsewhere. */
  variant: "menu" | "toggle";
  className?: string;
};

export function LanguagePicker({ variant, className }: LanguagePickerProps) {
  const props = {
    languages: LANGUAGES,
    value: getLocale(),
    onValueChange: (locale: (typeof LANGUAGES)[number]["value"]) =>
      void setLocale(locale),
    label: m.language_menu_label(),
  };

  return variant === "menu" ? (
    <LanguageMenu {...props} />
  ) : (
    <LanguageToggle {...props} className={className} />
  );
}
