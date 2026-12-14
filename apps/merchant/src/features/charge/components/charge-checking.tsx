import { Card, CardContent } from "@repo/ui/components/card";

import { PaymentStatus } from "#/features/charge/components/payment-status";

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
    <Card className="m-auto w-full max-w-md">
      <CardContent className="flex flex-col items-center py-4">
        <PaymentStatus
          status={error ? "error" : "checking"}
          onRetry={onRetry}
        />
      </CardContent>
    </Card>
  );
}
