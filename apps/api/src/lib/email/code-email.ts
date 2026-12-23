import type { Locale } from "@repo/i18n/locales";

import type { Email } from "#/lib/email/sender";

const TEXTS: Record<
  Locale,
  { subject: string; text: (code: string, minutes: number) => string[] }
> = {
  en: {
    subject: "Your uallet code",
    text: (code, minutes) => [
      `Your uallet code is ${code}. It expires in ${minutes} minutes.`,
      "If you didn't ask for it, ignore this email: nobody can get in without the code.",
    ],
  },
  es: {
    subject: "Tu código de uallet",
    text: (code, minutes) => [
      `Tu código de uallet es ${code}. Caduca en ${minutes} minutos.`,
      "Si no lo has pedido, ignora este correo: nadie puede entrar sin el código.",
    ],
  },
};

/**
 * In the language the app was in when it asked for the code. The code goes in
 * the body only: subjects end up in more logs and previews.
 */
export function codeEmail({
  to,
  code,
  locale,
  ttlMs,
}: {
  to: string;
  code: string;
  locale: Locale;
  /** How long the code lasts, which the email says in minutes. */
  ttlMs: number;
}): Email {
  const { subject, text } = TEXTS[locale];
  return { to, subject, text: text(code, ttlMs / 60_000).join("\n") };
}
