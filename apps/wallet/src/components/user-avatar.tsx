import { UserRoundIcon } from "lucide-react";

import { Avatar, AvatarFallback } from "@repo/ui/components/avatar";
import { cn } from "@repo/ui/lib/utils";

import { useConnectedAccount } from "#/hooks/use-connected-account";
import { initials } from "#/utils/initials";

export function UserAvatar({ className }: { className?: string }) {
  const { user } = useConnectedAccount();
  const letters = initials(user.name ?? user.email ?? "");

  return (
    <Avatar aria-hidden className={cn("size-9", className)}>
      <AvatarFallback className="bg-secondary font-semibold text-secondary-foreground">
        {letters || <UserRoundIcon className="size-1/2" />}
      </AvatarFallback>
    </Avatar>
  );
}
