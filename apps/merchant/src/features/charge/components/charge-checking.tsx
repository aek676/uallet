import { LoaderCircleIcon, RefreshCwIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";
import { Card, CardContent } from "@repo/ui/components/card";

import { m } from "#/paraglide/messages.js";

type ChargeCheckingProps = {
  error: boolean;
  onRetry: () => void;
};

/**
 * Stands in for the QR where it would be wrong, with no QR and no "Expired":
 * a charge the API already marked paid while the watcher finds the payment
 * again, or a payment being checked after the charge expired.
 */
export function ChargeChecking({ error, onRetry }: ChargeCheckingProps) {
  return (
    <Card className="w-full max-w-sm">
      <CardContent className="flex flex-col items-center gap-4">
        {error ? (
          <div
            role="alert"
            className="flex flex-col items-center gap-2 text-center text-sm"
          >
            <p className="text-destructive">
              {m.merchant_charge_qr_listen_error()}
            </p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              <RefreshCwIcon />
              {m.retry()}
            </Button>
          </div>
        ) : (
          <output className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircleIcon className="size-4 animate-spin" />
            {m.merchant_charge_qr_checking()}
          </output>
        )}
      </CardContent>
    </Card>
  );
}
