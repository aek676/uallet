import { Card, CardContent } from "@repo/ui/components/card";
import { FieldSeparator } from "@repo/ui/components/field";

import { EmailLogin } from "#/features/auth/components/email-login";
import { GoogleLogin } from "#/features/auth/components/google-login";
import { LoginShell } from "#/features/auth/components/login-shell";
import { useLogin } from "#/features/auth/hooks/use-login";
import { m } from "#/paraglide/messages.js";

export function LoginScreen() {
  const { login, pending } = useLogin();
  const disabled = pending !== null;

  return (
    <LoginShell>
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
    </LoginShell>
  );
}
