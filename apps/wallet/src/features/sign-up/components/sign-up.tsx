import { CodeScreen } from "#/features/sign-up/components/code-screen";
import { EmailScreen } from "#/features/sign-up/components/email-screen";
import {
  DailyLimitScreen,
  ReadyScreen,
  WalletExistsScreen,
} from "#/features/sign-up/components/end-screens";
import { WalletStep } from "#/features/sign-up/components/wallet-step";
import { useSignUp } from "#/features/sign-up/hooks/use-sign-up";
import { passkeyOf } from "#/features/sign-up/utils/sign-up-state";

type SignUpProps = {
  /** The wallet is there and the API has opened the student's session. */
  onCreated: () => void;
};

/** A student's sign-up: email, code, passkey, wallet. */
export function SignUp({ onCreated }: SignUpProps) {
  const { state, dispatch } = useSignUp();
  const { screen, attempt } = state;

  switch (screen.step) {
    case "email":
      return <EmailScreen sent={state.sent} dispatch={dispatch} />;
    case "code":
      return <CodeScreen screen={screen} dispatch={dispatch} />;
    case "wallet":
      return (
        <WalletStep
          screen={screen}
          passkey={passkeyOf(state, screen.email)}
          attempt={attempt}
          dispatch={dispatch}
          onCreated={onCreated}
        />
      );
    case "ready":
      return <ReadyScreen address={screen.address} />;
    case "wallet-exists":
      return <WalletExistsScreen email={screen.email} />;
    default:
      return <DailyLimitScreen />;
  }
}
