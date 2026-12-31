import { Link } from "@tanstack/react-router";

import { Button } from "@repo/ui/components/button";
import { Card, CardContent } from "@repo/ui/components/card";
import { FieldSeparator } from "@repo/ui/components/field";
import { LanguageToggle } from "@repo/ui/components/language-toggle";

import campusPayment from "#/assets/campus-payment.webp";
import { ENV } from "#/config/env";
import { EmailLogin } from "#/features/auth/components/email-login";
import { GoogleLogin } from "#/features/auth/components/google-login";
import { useLogin } from "#/features/auth/hooks/use-login";
import { LANGUAGES } from "#/lib/i18n";
import { m } from "#/paraglide/messages.js";
import { getLocale, setLocale } from "#/paraglide/runtime.js";

export function LoginScreen() {
  const { login, pending } = useLogin();
  const disabled = pending !== null;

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
        <Card>
          <CardContent className="flex flex-col gap-5 sm:px-6">
            <EmailLogin
              onSubmit={(email) => login({ method: "email", email })}
              disabled={disabled}
              pending={pending === "email"}
            />
            <FieldSeparator>{m.or()}</FieldSeparator>
            <GoogleLogin
              onClick={() => login({ method: "google" })}
              disabled={disabled}
              pending={pending === "google"}
            />
          </CardContent>
        </Card>
        {ENV.passkeyWallet && (
          <Button
            variant="outline"
            size="xl"
            nativeButton={false}
            render={<Link to="/sign-up" />}
          >
            {m.wallet_sign_up_link()}
          </Button>
        )}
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
