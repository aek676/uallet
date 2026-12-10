import { LogOutIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";

import { useLogout } from "#/features/auth/hooks/use-logout";
import { m } from "#/paraglide/messages.js";

type LogoutButtonProps = {
  /** Red, for a settings row; neutral under a card's main action. */
  destructive?: boolean;
  className?: string;
};

export function LogoutButton({
  destructive = false,
  className = "",
}: LogoutButtonProps) {
  const { logout, loggingOut } = useLogout();
  const tone = destructive
    ? "text-destructive hover:bg-destructive-muted hover:text-destructive"
    : "text-muted-foreground";

  return (
    <Button
      variant="ghost"
      size="xl"
      className={`${tone} ${className}`}
      disabled={loggingOut}
      onClick={() => void logout()}
    >
      {loggingOut ? <Spinner aria-hidden /> : <LogOutIcon />}
      {m.log_out()}
    </Button>
  );
}
