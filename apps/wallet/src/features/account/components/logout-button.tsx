import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { useEmbeddedWallet } from "@repo/embedded-wallet/react";
import { Button } from "@repo/ui/components/button";
import { Spinner } from "@repo/ui/components/spinner";

import { m } from "#/paraglide/messages.js";

export function LogoutButton() {
  const wallet = useEmbeddedWallet();
  const queryClient = useQueryClient();
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try {
      await wallet.logout();
      queryClient.clear();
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
