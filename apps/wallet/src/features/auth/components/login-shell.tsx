import type { ReactNode } from "react";

import { LanguageToggle } from "@repo/ui/components/language-toggle";

import campusPayment from "#/assets/campus-payment.webp";
import { LANGUAGES } from "#/lib/i18n";
import { m } from "#/paraglide/messages.js";
import { getLocale, setLocale } from "#/paraglide/runtime.js";

/** What every login screen has: the brand over it and the language under it. */
export function LoginShell({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-svh w-full max-w-md flex-col px-5 py-8 sm:py-12">
      <main className="flex flex-1 flex-col justify-center gap-7">
        <section className="flex flex-col items-center gap-2 text-center">
          <h1 className="text-4xl font-bold tracking-tight text-primary">
            Uallet
          </h1>
          <p className="text-muted-foreground">{m.wallet_login_tagline()}</p>
          <img
            src={campusPayment}
            alt=""
            width={880}
            height={491}
            className="mt-3 aspect-video w-full rounded-xl bg-card object-cover ring-1 ring-foreground/10"
          />
        </section>
        {children}
      </main>
      <footer className="flex justify-center pt-8">
        <LanguageToggle
          languages={LANGUAGES}
          value={getLocale()}
          onValueChange={(locale) => void setLocale(locale)}
          label={m.language_menu_label()}
        />
      </footer>
    </div>
  );
}
