import { useMutation } from "@tanstack/react-query";
import { useBlocker } from "@tanstack/react-router";
import {
  CircleCheckIcon,
  IdCardIcon,
  ShieldIcon,
  SmartphoneIcon,
  WalletIcon,
} from "lucide-react";
import { toast } from "sonner";

import { signGuardian } from "@repo/payments/swig-wallet-creation";
import { Badge } from "@repo/ui/components/badge";
import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";

import { Caption } from "#/components/caption";
import { Message } from "#/components/message";
import { Rows } from "#/components/rows";
import { createWallet } from "#/features/sign-up/api/create-wallet";
import {
  Progress,
  SignUpLayout,
} from "#/features/sign-up/components/sign-up-layout";
import type { Dispatch } from "#/features/sign-up/hooks/use-sign-up";
import type { WalletPreparation } from "#/features/sign-up/hooks/use-wallet-preparation";
import {
  creationFailureOf,
  retryErrorText,
} from "#/features/sign-up/utils/sign-up-errors";
import type { WalletScreen } from "#/features/sign-up/utils/sign-up-state";
import {
  toWalletBody,
  type WalletBody,
} from "#/features/sign-up/utils/wallet-body";
import { useFocusOnMount } from "#/hooks/use-focus-on-mount";
import { type Passkey, PasskeyError, signWithPasskey } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";
import { passkeyMessage } from "#/utils/passkey-message";

type ActivateScreenProps = {
  screen: WalletScreen;
  passkey: Passkey;
  preparation: NonNullable<WalletPreparation["data"]>;
  dispatch: Dispatch;
  onCreated: () => void;
};

/** The passkey's answer that names the guardian, as the API takes it. */
async function signBody(
  passkey: Passkey,
  { config, feePayer, slot }: ActivateScreenProps["preparation"],
) {
  const assertion = await signGuardian({
    config,
    feePayer,
    slot,
    passkey: passkey.publicKey,
    sign: signWithPasskey(passkey),
  });
  return toWalletBody(passkey, slot, assertion);
}

/** The second tap: the passkey names the guardian and the wallet is created. */
export function ActivateScreen({
  screen: { proof, body, notice },
  passkey,
  preparation,
  dispatch,
  onCreated,
}: ActivateScreenProps) {
  const activate = useMutation({
    networkMode: "always",
    mutationFn: async (signed: Promise<WalletBody>) => {
      const request = await signed;
      dispatch({ type: "signed", body: request });
      try {
        // The API also sets the session's cookie: the student is logged in.
        const { address } = await createWallet({ body: request, proof });
        onCreated();
        dispatch({ type: "created", address });
      } catch (error) {
        const failure = creationFailureOf(error);
        if (failure.kind !== "retry") {
          dispatch({ type: "creation-failed", failure });
        }
        throw error;
      }
    },
  });
  const sending = activate.isPending && body !== null;
  const passkeyFailure =
    activate.error instanceof PasskeyError
      ? passkeyMessage(activate.error)
      : null;
  useFocusOnMount();

  // Leaving now would hide whether the wallet was created.
  useBlocker({
    shouldBlockFn: () => {
      toast.info(m.wallet_sign_up_in_progress());
      return true;
    },
    enableBeforeUnload: true,
    disabled: !sending,
  });

  return (
    <SignUpLayout
      badge={
        <Badge variant="success" size="lg">
          <CircleCheckIcon aria-hidden />
          {m.wallet_sign_up_passkey_created()}
        </Badge>
      }
      icon={<ShieldIcon />}
      title={m.wallet_sign_up_activate_title()}
      description={<p>{m.wallet_sign_up_activate_description()}</p>}
      actions={
        <>
          {sending && <Progress>{m.wallet_sign_up_creating_hint()}</Progress>}
          {!activate.isPending && body !== null && (
            <Message isError>{retryErrorText(activate.error)}</Message>
          )}
          {notice === "sign-again" &&
            !activate.isPending &&
            !passkeyFailure && (
              <Message isError>{m.wallet_sign_up_sign_again()}</Message>
            )}
          {passkeyFailure && (
            <Message isError={passkeyFailure.isError}>
              {passkeyFailure.text}
            </Message>
          )}
          {body === null ? (
            <Button
              size="xl"
              disabled={activate.isPending}
              onClick={() => activate.mutate(signBody(passkey, preparation))}
            >
              {activate.isPending && <Spinner aria-hidden />}
              {m.wallet_sign_up_activate()}
            </Button>
          ) : (
            <Button
              size="xl"
              disabled={activate.isPending}
              onClick={() => activate.mutate(Promise.resolve(body))}
            >
              {activate.isPending && <Spinner aria-hidden />}
              {activate.isPending ? m.wallet_sign_up_creating() : m.retry()}
            </Button>
          )}
          <Caption>{m.wallet_sign_up_activate_caption()}</Caption>
        </>
      }
    >
      <Rows
        title={m.wallet_sign_up_recovery_title()}
        rows={[
          { icon: <SmartphoneIcon />, title: m.wallet_sign_up_recovery_ask() },
          { icon: <IdCardIcon />, title: m.wallet_sign_up_recovery_check() },
          { icon: <WalletIcon />, title: m.wallet_sign_up_recovery_move() },
        ]}
      />
      <p className="text-center text-xs text-pretty text-muted-foreground">
        {m.wallet_sign_up_recovery_note()}
      </p>
    </SignUpLayout>
  );
}
