import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { useEmbeddedWallet } from "@repo/embedded-wallet/react";

import { m } from "#/paraglide/messages.js";

export function useLogout() {
  const wallet = useEmbeddedWallet();
  const queryClient = useQueryClient();
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try {
      // Web3Auth reloads the page to finish: `loggingOut` stays on until then.
      // It may also wait for an API session being opened (up to 10 s).
      await wallet.logout();
      // Nothing of this account stays for the next one.
      queryClient.clear();
    } catch (error) {
      if (import.meta.env.DEV) console.warn("Couldn't log out", error);
      toast.error(m.log_out_failed());
      setLoggingOut(false);
    }
  }

  return { logout, loggingOut };
}
