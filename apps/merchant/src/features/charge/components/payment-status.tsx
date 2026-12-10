import { CircleAlertIcon, RefreshCwIcon } from "lucide-react";

import { Alert, AlertDescription } from "@repo/ui/components/alert";
import { Badge } from "@repo/ui/components/badge";
import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";

import { m } from "#/paraglide/messages.js";

type PaymentStatusProps = {
  status: "waiting" | "checking" | "error";
  onRetry: () => void;
};

/**
 * Where the payment is: awaited, being checked, or no longer listened for
 * (with a retry: a payment that already landed shows up then).
 */
export function PaymentStatus({ status, onRetry }: PaymentStatusProps) {
  if (status === "error") {
    return (
      <div className="flex w-full max-w-sm flex-col items-center gap-3">
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertDescription>
            {m.merchant_charge_qr_listen_error()}
          </AlertDescription>
        </Alert>
        <Button variant="outline" onClick={onRetry}>
          <RefreshCwIcon />
          {m.retry()}
        </Button>
      </div>
    );
  }

  // An `output`: the status is announced as it changes.
  return (
    <Badge variant="secondary" size="lg" render={<output />}>
      {status === "checking" ? (
        <Spinner aria-hidden />
      ) : (
        <span
          aria-hidden
          className="size-2 animate-pulse rounded-full bg-primary"
        />
      )}
      {status === "checking"
        ? m.merchant_charge_qr_checking()
        : m.merchant_charge_qr_waiting()}
    </Badge>
  );
}
