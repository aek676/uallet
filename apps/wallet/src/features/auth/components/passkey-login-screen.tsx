import { Link } from "@tanstack/react-router";
import { FingerprintPatternIcon } from "lucide-react";
import { type ComponentProps, useState } from "react";

import { isApiError } from "@repo/api-client/errors";
import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";

import { Message } from "#/components/message";
import { LoginShell } from "#/features/auth/components/login-shell";
import { NoPasskeyScreen } from "#/features/auth/components/no-passkey-screen";
import { usePasskeyLogin } from "#/features/auth/hooks/use-passkey-login";
import { loginMessage } from "#/features/auth/utils/login-errors";
import { m } from "#/paraglide/messages.js";
import { requestErrorText } from "#/utils/request-error-text";

type Variant = ComponentProps<typeof Button>["variant"];

function SignUpLink({ variant }: { variant: Variant }) {
  return (
    <Button
      variant={variant}
      size="xl"
      nativeButton={false}
      render={<Link to="/sign-up" />}
    >
      {m.wallet_sign_up_link()}
    </Button>
  );
}

/** The login of the passkey wallet: one tap, nothing typed. */
export function PasskeyLoginScreen() {
  const login = usePasskeyLogin();
  const [showOptions, setShowOptions] = useState(false);

  // In place, not a route: the URL stays for after logging in.
  if (showOptions) {
    return <NoPasskeyScreen onBack={() => setShowOptions(false)} />;
  }

  const { data, error: challengeError, refetch } = login.challenge;
  const code = isApiError(login.error) ? login.error.code : undefined;
  const noWallet = code === "no_wallet";
  const unknownPasskey = code === "unknown_passkey";
  const noNonce = data === undefined && challengeError !== null;
  const message = login.error
    ? loginMessage(login.error)
    : noNonce
      ? { text: requestErrorText(challengeError), isError: true }
      : null;
  const variant = noWallet ? "outline" : "default";

  function mainButton() {
    if (login.signed && !login.pending) {
      return (
        <Button size="xl" onClick={login.resend}>
          {m.retry()}
        </Button>
      );
    }
    if (noNonce) {
      return (
        <Button size="xl" variant={variant} onClick={() => void refetch()}>
          {m.retry()}
        </Button>
      );
    }
    const waiting = login.pending || data === undefined;
    return (
      <Button
        size="xl"
        variant={variant}
        disabled={waiting}
        onClick={() => data && login.signIn(data.nonce)}
      >
        {waiting ? <Spinner aria-hidden /> : <FingerprintPatternIcon />}
        {m.wallet_login_passkey()}
      </Button>
    );
  }

  const options = (
    <Button
      variant={unknownPasskey ? "outline" : "ghost"}
      size="xl"
      onClick={() => setShowOptions(true)}
    >
      {m.wallet_login_options_link()}
    </Button>
  );

  return (
    <LoginShell>
      <div className="flex flex-col gap-3">
        {!login.supported && (
          <Message isError>{m.wallet_login_unsupported()}</Message>
        )}
        {message && <Message isError={message.isError}>{message.text}</Message>}
        {/* Finishing the sign-up is the way on for who has no wallet yet. */}
        {noWallet && <SignUpLink variant="default" />}
        {login.supported && mainButton()}
        {unknownPasskey && options}
        {!noWallet && (
          <SignUpLink variant={unknownPasskey ? "ghost" : "outline"} />
        )}
        {!unknownPasskey && options}
      </div>
    </LoginShell>
  );
}
