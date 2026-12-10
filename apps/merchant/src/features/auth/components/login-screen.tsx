import { BadgePercentIcon, SmartphoneIcon, ZapIcon } from "lucide-react";

import { Card, CardContent, CardHeader } from "@repo/ui/components/card";
import { Separator } from "@repo/ui/components/separator";

import { LanguagePicker } from "#/components/language-picker";
import { EmailLogin } from "#/features/auth/components/email-login";
import { GoogleLogin } from "#/features/auth/components/google-login";
import { useLogin } from "#/features/auth/hooks/use-login";
import { m } from "#/paraglide/messages.js";

const FEATURES = [
  {
    id: "device",
    icon: SmartphoneIcon,
    text: m.merchant_login_feature_device,
  },
  { id: "fast", icon: ZapIcon, text: m.merchant_login_feature_fast },
  {
    id: "no-fees",
    icon: BadgePercentIcon,
    text: m.merchant_login_feature_no_fees,
  },
] as const;

function OrSeparator() {
  return (
    <div className="flex items-center gap-3 text-xs font-medium text-muted-foreground">
      <Separator className="flex-1" />
      {m.or()}
      <Separator className="flex-1" />
    </div>
  );
}

export function LoginScreen() {
  const { login, pending } = useLogin();
  const disabled = pending !== null;

  return (
    <div className="flex flex-1 flex-col lg:flex-row">
      <section className="flex flex-col gap-8 bg-primary px-6 pt-12 pb-24 text-primary-foreground sm:px-12 lg:w-1/2 lg:justify-between lg:p-16">
        <p className="text-xl font-semibold tracking-tight">
          {m.merchant_brand()}
        </p>
        <div className="flex flex-col gap-8">
          <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-5xl lg:text-6xl">
            {m.merchant_login_headline()}
          </h1>
          <ul className="flex flex-col gap-4">
            {FEATURES.map(({ id, icon: Icon, text }) => (
              <li key={id} className="flex items-center gap-4 text-lg">
                <span
                  aria-hidden
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-foreground/15"
                >
                  <Icon className="size-5" />
                </span>
                {text()}
              </li>
            ))}
          </ul>
        </div>
        <p className="hidden text-sm text-primary-foreground/75 lg:block">
          {m.merchant_login_footer()}
        </p>
      </section>
      <main className="flex flex-1 flex-col items-center px-4 pb-10 lg:justify-center lg:px-12 lg:pb-0">
        <div className="-mt-16 flex w-full max-w-md flex-col gap-6 lg:mt-0">
          <Card>
            <CardHeader className="sm:px-8">
              <h2 className="text-2xl font-semibold tracking-tight">
                {m.merchant_login_title()}
              </h2>
            </CardHeader>
            <CardContent className="flex flex-col gap-5 sm:px-8">
              <EmailLogin
                onSubmit={(email) => login({ method: "email", email })}
                disabled={disabled}
                pending={pending === "email"}
              />
              <OrSeparator />
              <GoogleLogin
                onClick={() => login({ method: "google" })}
                disabled={disabled}
                pending={pending === "google"}
              />
              <p className="text-center text-sm text-pretty text-muted-foreground">
                {m.merchant_login_registered_hint()}
              </p>
            </CardContent>
          </Card>
          <LanguagePicker variant="toggle" className="self-center" />
        </div>
      </main>
    </div>
  );
}
