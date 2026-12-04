import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";

import { LoadingScreen } from "#/components/loading-screen";
import {
  type ChargeLoadFailure,
  chargeProblemMessage,
} from "#/features/pay/utils/payable-charge";
import { m } from "#/paraglide/messages.js";

type ChargeLoadCardProps = {
  /** `null` while the charge loads. */
  failure: ChargeLoadFailure | null;
  onRetry: () => void;
  onCancel: () => void;
};

/** The wait for a charge that couldn't be loaded yet. */
export function ChargeLoadCard({
  failure,
  onRetry,
  onCancel,
}: ChargeLoadCardProps) {
  if (failure === null) {
    return <LoadingScreen label={m.wallet_charge_loading()} />;
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>{m.wallet_charge_load_error_title()}</CardTitle>
        <CardDescription>{chargeProblemMessage(failure)}</CardDescription>
      </CardHeader>
      <CardFooter className="flex gap-2">
        <Button variant="ghost" className="flex-1" onClick={onCancel}>
          {m.wallet_back()}
        </Button>
        <Button className="flex-1" onClick={onRetry}>
          {m.retry()}
        </Button>
      </CardFooter>
    </Card>
  );
}
