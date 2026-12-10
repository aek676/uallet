import { LogOutIcon } from "lucide-react";

import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";
import { cn } from "@repo/ui/lib/utils";

import { useLogout } from "#/features/auth/hooks/use-logout";
import { m } from "#/paraglide/messages.js";

type LogoutButtonProps = {
  /** Outlined in red, for a settings row; quiet under a card's main action. */
  destructive?: boolean;
  className?: string;
};

export function LogoutButton({
  destructive = false,
  className,
}: LogoutButtonProps) {
  const { logout, loggingOut } = useLogout();

  return (
    <Button
      variant={destructive ? "destructive-outline" : "ghost"}
      size="xl"
      className={cn(!destructive && "text-muted-foreground", className)}
      disabled={loggingOut}
      onClick={() => void logout()}
    >
      {loggingOut ? <Spinner aria-hidden /> : <LogOutIcon />}
      {m.log_out()}
    </Button>
  );
}
