import { Button } from "@repo/ui/components/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@repo/ui/components/card";

import { LogoutButton } from "#/features/auth/components/logout-button";
import { m } from "#/paraglide/messages.js";

type AccessErrorProps = {
  reason: "expired" | "unavailable";
  onRetry: () => void;
};

export function AccessError({ reason, onRetry }: AccessErrorProps) {
  const expired = reason === "expired";

  return (
    <Card className="w-full max-w-sm">
      <CardHeader role="alert">
        <CardTitle>
          {expired
            ? m.merchant_session_expired_title()
            : m.merchant_access_error_title()}
        </CardTitle>
        <CardDescription>
          {expired
            ? m.merchant_session_expired_description()
            : m.merchant_access_error_description()}
        </CardDescription>
      </CardHeader>
      <CardFooter className="flex flex-col gap-2">
        {!expired && (
          <Button className="w-full" onClick={onRetry}>
            {m.retry()}
          </Button>
        )}
        <LogoutButton />
      </CardFooter>
    </Card>
  );
}
