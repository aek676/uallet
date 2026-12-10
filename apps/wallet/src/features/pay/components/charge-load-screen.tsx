import { CloudOffIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";

import { CloseButton } from "#/components/flow-screen";
import { LoadingScreen } from "#/components/loading-screen";
import { ResultScreen } from "#/components/result-screen";
import {
  type ChargeLoadFailure,
  chargeProblemMessage,
} from "#/features/pay/utils/payable-charge";
import { m } from "#/paraglide/messages.js";

type ChargeLoadScreenProps = {
  failure: ChargeLoadFailure | null;
  onRetry: () => void;
  onCancel: () => void;
};

/** The charge while it loads, or why it didn't: worth trying again. */
export function ChargeLoadScreen({
  failure,
  onRetry,
  onCancel,
}: ChargeLoadScreenProps) {
  if (failure === null) {
    return <LoadingScreen label={m.wallet_charge_loading()} />;
  }

  return (
    <ResultScreen
      tone="destructive"
      icon={<CloudOffIcon />}
      title={m.wallet_charge_load_error_title()}
      description={<p>{chargeProblemMessage(failure)}</p>}
      leading={<CloseButton onClick={onCancel} />}
      announce="alert"
      actions={
        <>
          <Button size="xl" onClick={onRetry}>
            {m.retry()}
          </Button>
          <Button variant="ghost" size="xl" onClick={onCancel}>
            {m.wallet_go_home()}
          </Button>
        </>
      }
    />
  );
}
