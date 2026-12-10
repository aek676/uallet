import { Button } from "@repo/ui/components/button";
import { GoogleIcon } from "@repo/ui/components/google-icon";
import { Spinner } from "@repo/ui/components/spinner";

import { m } from "#/paraglide/messages.js";

type GoogleLoginProps = {
  onClick: () => Promise<void>;
  disabled: boolean;
  pending: boolean;
};

export function GoogleLogin({ onClick, disabled, pending }: GoogleLoginProps) {
  return (
    <Button
      variant="outline"
      size="xl"
      disabled={disabled}
      onClick={() => void onClick()}
    >
      {pending ? <Spinner aria-hidden /> : <GoogleIcon />}
      {m.login_with_google()}
    </Button>
  );
}
