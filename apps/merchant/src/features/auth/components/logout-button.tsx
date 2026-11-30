import { LoaderCircleIcon, LogOutIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";

import { useLogout } from "#/features/auth/hooks/use-logout";
import { m } from "#/paraglide/messages.js";

type LogoutButtonProps = {
  /** `icon` for the header, `full` (labelled, full width) for a card. */
  variant?: "icon" | "full";
};

export function LogoutButton({ variant = "full" }: LogoutButtonProps) {
  const { logout, loggingOut } = useLogout();
  const icon = loggingOut ? (
    <LoaderCircleIcon className="animate-spin" />
  ) : (
    <LogOutIcon />
  );

  if (variant === "icon") {
    return (
      <Button
        variant="ghost"
        size="icon"
        aria-label={m.merchant_log_out()}
        title={m.merchant_log_out()}
        disabled={loggingOut}
        onClick={() => void logout()}
      >
        {icon}
      </Button>
    );
  }

  return (
    <Button
      variant="outline"
      className="w-full"
      disabled={loggingOut}
      onClick={() => void logout()}
    >
      {icon}
      {m.merchant_log_out()}
    </Button>
  );
}
