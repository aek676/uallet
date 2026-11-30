import { useState } from "react";
import { toast } from "sonner";

import { useEmbeddedWallet } from "@repo/embedded-wallet/react";

import { m } from "#/paraglide/messages.js";

export function useLogout() {
  const wallet = useEmbeddedWallet();
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try {
      // Web3Auth reloads the page to finish: `loggingOut` stays on until then.
      // It may also wait for an API session being opened (up to 10 s).
      await wallet.logout();
    } catch (error) {
      if (import.meta.env.DEV) console.warn("Couldn't log out", error);
      toast.error(m.merchant_log_out_failed());
      setLoggingOut(false);
    }
  }

  return { logout, loggingOut };
}
