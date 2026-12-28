import { UserKeyIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";

import { Message } from "#/components/message";
import { ActivateScreen } from "#/features/sign-up/components/activate-screen";
import { PasskeyScreen } from "#/features/sign-up/components/passkey-screen";
import {
  Progress,
  SignUpLayout,
} from "#/features/sign-up/components/sign-up-layout";
import type { Dispatch } from "#/features/sign-up/hooks/use-sign-up";
import {
  useWalletPreparation,
  type WalletPreparation,
} from "#/features/sign-up/hooks/use-wallet-preparation";
import { preparationErrorText } from "#/features/sign-up/utils/sign-up-errors";
import type { WalletScreen } from "#/features/sign-up/utils/sign-up-state";
import { useFocusOnMount } from "#/hooks/use-focus-on-mount";
import type { Passkey } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";

type WalletStepProps = {
  screen: WalletScreen;
  /** This email's passkey, once created: there's never a second one. */
  passkey: Passkey | null;
  attempt: number;
  dispatch: Dispatch;
  onCreated: () => void;
};

/** Past the code: create the passkey, then activate the wallet. */
export function WalletStep({
  screen,
  passkey,
  attempt,
  dispatch,
  onCreated,
}: WalletStepProps) {
  const preparation = useWalletPreparation(screen, attempt, dispatch);

  // Nothing before knowing the email has no wallet, nor what to sign.
  if (preparation.data === undefined) {
    return <Preparing preparation={preparation} />;
  }
  return passkey === null ? (
    <PasskeyScreen screen={screen} dispatch={dispatch} />
  ) : (
    <ActivateScreen
      screen={screen}
      passkey={passkey}
      preparation={preparation.data}
      dispatch={dispatch}
      onCreated={onCreated}
    />
  );
}

function Preparing({ preparation }: { preparation: WalletPreparation }) {
  const { error, isFetching, refetch } = preparation;
  useFocusOnMount();

  return (
    <SignUpLayout
      step={3}
      icon={<UserKeyIcon />}
      title={m.wallet_sign_up_preparing_title()}
      actions={
        error && (
          <Button
            size="xl"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            {isFetching && <Spinner aria-hidden />}
            {m.retry()}
          </Button>
        )
      }
    >
      {error ? (
        <Message isError>{preparationErrorText(error)}</Message>
      ) : (
        <Progress>{m.loading()}</Progress>
      )}
    </SignUpLayout>
  );
}
