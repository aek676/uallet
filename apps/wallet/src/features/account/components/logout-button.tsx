import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";

import { useConnectedAccount } from "#/hooks/use-connected-account";
import { clearAccountCache } from "#/lib/query-client";
import { m } from "#/paraglide/messages.js";

export function LogoutButton() {
  const { logout: endSession } = useConnectedAccount();
  const queryClient = useQueryClient();
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try {
      await endSession();
      clearAccountCache(queryClient);
    } catch (error) {
      if (import.meta.env.DEV) console.warn("Couldn't log out", error);
      toast.error(m.log_out_failed());
      setLoggingOut(false);
    }
  }

  return (
    <Button
      variant="ghost"
      size="lg"
      className="mx-auto px-6 text-[0.9375rem] text-destructive hover:bg-destructive-muted hover:text-destructive"
      disabled={loggingOut}
      onClick={() => void logout()}
    >
      {loggingOut && <Spinner />}
      {m.log_out()}
    </Button>
  );
}
