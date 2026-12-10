import { RefreshCwIcon } from "lucide-react";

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
      <div
        role="alert"
        className="flex flex-col items-center gap-3 text-center text-sm"
      >
        <p className="max-w-sm text-destructive">
          {m.merchant_charge_qr_listen_error()}
        </p>
        <Button variant="outline" onClick={onRetry}>
          <RefreshCwIcon />
          {m.retry()}
        </Button>
      </div>
    );
  }

  return (
    <output className="inline-flex items-center gap-2 rounded-full bg-secondary px-4 py-1.5 text-sm font-medium text-secondary-foreground">
      {status === "checking" ? (
        <Spinner aria-hidden className="size-4" />
      ) : (
        <span
          aria-hidden
          className="size-2 animate-pulse rounded-full bg-primary"
        />
      )}
      {status === "checking"
        ? m.merchant_charge_qr_checking()
        : m.merchant_charge_qr_waiting()}
    </output>
  );
}
