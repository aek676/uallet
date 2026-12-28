import { useMutation } from "@tanstack/react-query";
import {
  FingerprintPatternIcon,
  ShieldCheckIcon,
  SmartphoneIcon,
  UserKeyIcon,
} from "lucide-react";

import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";

import { Caption } from "#/components/caption";
import { BackButton, BackLink } from "#/components/flow-screen";
import { Message } from "#/components/message";
import { Rows } from "#/components/rows";
import { SignUpLayout } from "#/features/sign-up/components/sign-up-layout";
import type { Dispatch } from "#/features/sign-up/hooks/use-sign-up";
import type { WalletScreen } from "#/features/sign-up/utils/sign-up-state";
import { useFocusOnMount } from "#/hooks/use-focus-on-mount";
import { createPasskey, type Passkey } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";
import { passkeyMessage } from "#/utils/passkey-message";

type PasskeyScreenProps = {
  screen: WalletScreen;
  dispatch: Dispatch;
};

/** The first tap: the passkey that will be the wallet's key. */
export function PasskeyScreen({
  screen: { email, notice },
  dispatch,
}: PasskeyScreenProps) {
  const create = useMutation({
    networkMode: "always",
    // Already asked: started by the tap itself, as Safari may require.
    mutationFn: async (asked: Promise<Passkey>) => {
      const passkey = await asked;
      dispatch({ type: "passkey-created", kept: { email, passkey } });
    },
  });
  const failure = create.error && passkeyMessage(create.error);
  useFocusOnMount();

  return (
    <SignUpLayout
      step={3}
      // The code is used up: back leaves the sign-up, which the draft keeps.
      // Not while the passkey is being created.
      leading={create.isPending ? <BackButton disabled /> : <BackLink to="/" />}
      icon={<UserKeyIcon />}
      title={m.wallet_sign_up_passkey_title()}
      description={<p>{m.wallet_sign_up_passkey_description()}</p>}
      actions={
        <>
          {notice === "new-passkey" && !failure && (
            <Message isError>{m.wallet_sign_up_new_passkey()}</Message>
          )}
          {failure && (
            <Message isError={failure.isError}>{failure.text}</Message>
          )}
          <Button
            size="xl"
            disabled={create.isPending}
            onClick={() => create.mutate(createPasskey(email))}
          >
            {create.isPending && <Spinner aria-hidden />}
            {m.wallet_sign_up_create_passkey()}
          </Button>
          <Caption>{m.wallet_sign_up_passkey_caption()}</Caption>
        </>
      }
    >
      <Rows
        rows={[
          {
            icon: <FingerprintPatternIcon />,
            title: m.wallet_sign_up_passkey_passwords_title(),
            text: m.wallet_sign_up_passkey_passwords_text(),
          },
          {
            icon: <ShieldCheckIcon />,
            title: m.wallet_sign_up_passkey_payments_title(),
            text: m.wallet_sign_up_passkey_payments_text(),
          },
          {
            icon: <SmartphoneIcon />,
            title: m.wallet_sign_up_passkey_private_title(),
            text: m.wallet_sign_up_passkey_private_text(),
          },
        ]}
      />
    </SignUpLayout>
  );
}
