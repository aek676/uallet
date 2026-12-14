import { ClockIcon, CloudOffIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";

import { StatusCard } from "#/components/status-card";
import { LogoutButton } from "#/features/auth/components/logout-button";
import { m } from "#/paraglide/messages.js";

type AccessErrorProps = {
  reason: "expired" | "unavailable";
  onRetry: () => void;
};

export function AccessError({ reason, onRetry }: AccessErrorProps) {
  const expired = reason === "expired";

  return (
    <StatusCard
      tone="destructive"
      icon={expired ? ClockIcon : CloudOffIcon}
      title={
        expired
          ? m.merchant_session_expired_title()
          : m.merchant_access_error_title()
      }
      description={
        expired
          ? m.merchant_session_expired_description()
          : m.merchant_access_error_description()
      }
      alert
      actions={
        <>
          {!expired && (
            <Button size="xl" onClick={onRetry}>
              {m.retry()}
            </Button>
          )}
          <LogoutButton />
        </>
      }
    />
  );
}
